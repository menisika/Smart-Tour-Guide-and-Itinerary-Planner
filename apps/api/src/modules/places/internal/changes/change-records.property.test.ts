import {
  attributeChangeOf,
  type AttributeValue,
  type ChangeOrigin,
  type ChangeRecord,
} from '@promenade/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { originKeyOf, sameState, sameValue } from './attributes.ts';
import { ChangeRecords, stateFromRecords, UndoRefusedError } from './change-records.ts';
import { InMemoryChangeStore } from './testing/in-memory-change-store.ts';

/**
 * The properties of change records (ADR-0027, point 11; ADR-0031, point 24)
 * over generated sequences of what happens to a Place: Sources offer values,
 * Curators edit, accept, reject, edit and accept, and undo.
 */

const ATTRIBUTES = ['typicalVisitSeconds', 'status', 'manual', 'name:en'] as const;
const VALUES: Readonly<Record<(typeof ATTRIBUTES)[number], readonly AttributeValue[]>> = {
  typicalVisitSeconds: [600, 1200, 1800],
  status: ['open', 'temporarily-closed', 'permanently-closed', 'unknown'],
  manual: [true, false],
  'name:en': [
    null,
    { name: 'Mill', origin: 'source', local: false },
    { name: 'Mlyn', origin: 'transliterated', local: false },
  ],
};
const SOURCES: readonly ChangeOrigin[] = [
  { kind: 'source', sourceId: 'map' },
  { kind: 'source', sourceId: 'wikidata' },
];
const PLACES = ['1', '2'] as const;

type Step =
  | {
      readonly kind: 'offer';
      readonly place: number;
      readonly attribute: number;
      readonly value: number;
      readonly source: number;
      readonly opened: boolean;
      readonly protectedPlace: boolean;
    }
  | {
      readonly kind: 'edit';
      readonly place: number;
      readonly attribute: number;
      readonly value: number;
    }
  | { readonly kind: 'accept' | 'reject' | 'undo'; readonly pick: number }
  | { readonly kind: 'edit-and-accept'; readonly pick: number; readonly value: number };

const index = fc.nat({ max: 999 });
const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant('offer' as const),
    place: index,
    attribute: index,
    value: index,
    source: index,
    opened: fc.boolean(),
    protectedPlace: fc.boolean(),
  }),
  fc.record({ kind: fc.constant('edit' as const), place: index, attribute: index, value: index }),
  fc.record({
    kind: fc.constantFrom('accept' as const, 'reject' as const, 'undo' as const),
    pick: index,
  }),
  fc.record({ kind: fc.constant('edit-and-accept' as const), pick: index, value: index }),
);

function at<Value>(list: readonly Value[], position: number): Value {
  const value = list[position % list.length];
  if (value === undefined) throw new Error('empty list');
  return value;
}

const CURATOR = { curatorId: 'curator' };
const SOURCE_EVIDENCE = {
  kind: 'source',
  recordId: 'r',
  snapshotId: null,
  revision: null,
  upstreamDate: null,
  retrievedOn: '2030-01-01',
} as const;

async function play(steps: readonly Step[]): Promise<{
  store: InMemoryChangeStore;
  changes: ChangeRecords;
  undoChecks: {
    readonly undone: ChangeRecord;
    readonly refused: boolean;
    readonly later: boolean;
  }[];
}> {
  const store = new InMemoryChangeStore();
  const changes = new ChangeRecords(store);
  for (const placeId of PLACES) {
    await changes.created(
      placeId,
      { typicalVisitSeconds: 1800, status: 'open', manual: false, 'name:en': null },
      at(SOURCES, 0),
      SOURCE_EVIDENCE,
      { adopted: false },
    );
  }
  const undoChecks: { undone: ChangeRecord; refused: boolean; later: boolean }[] = [];

  for (const step of steps) {
    const all = store.allRecords();
    switch (step.kind) {
      case 'offer': {
        const attribute = at(ATTRIBUTES, step.attribute);
        await changes.offer(
          at(PLACES, step.place),
          attribute,
          at(VALUES[attribute], step.value),
          at(SOURCES, step.source),
          SOURCE_EVIDENCE,
          { place: { protected: step.protectedPlace, openedArea: step.opened } },
        );
        break;
      }
      case 'edit': {
        const attribute = at(ATTRIBUTES, step.attribute);
        await changes.edit(
          at(PLACES, step.place),
          attribute,
          at(VALUES[attribute], step.value),
          CURATOR,
        );
        break;
      }
      case 'accept':
      case 'reject': {
        const open = all.filter((record) => record.state === 'proposed');
        if (open.length === 0) break;
        const proposal = at(open, step.pick);
        if (step.kind === 'accept') await changes.accept(proposal.recordId, CURATOR);
        else await changes.reject(proposal.recordId, CURATOR);
        break;
      }
      case 'edit-and-accept': {
        const open = all.filter((record) => record.state === 'proposed');
        if (open.length === 0) break;
        const proposal = at(open, step.pick);
        const attribute = attributeChangeOf(proposal.subject)?.attribute ?? 'manual';
        const values = VALUES[attribute as (typeof ATTRIBUTES)[number]];
        await changes.editAndAccept(proposal.recordId, at(values, step.value), CURATOR);
        break;
      }
      case 'undo': {
        const applied = all.filter(
          (record) =>
            (record.state === 'applied' || record.state === 'accepted') &&
            attributeChangeOf(record.subject) !== null,
        );
        if (applied.length === 0) break;
        const undone = at(applied, step.pick);
        const attribute = attributeChangeOf(undone.subject)?.attribute;
        const later = all.some(
          (record) =>
            Number(record.recordId) > Number(undone.recordId) &&
            record.placeId === undone.placeId &&
            (record.state === 'applied' || record.state === 'accepted') &&
            attributeChangeOf(record.subject)?.attribute === attribute,
        );
        let refused = false;
        try {
          const record = await changes.undo(undone.recordId, CURATOR);
          const change = attributeChangeOf(undone.subject);
          expect(
            sameValue(store.stateOf(undone.placeId)[change?.attribute ?? ''] ?? null, change?.from),
          ).toBe(true);
          expect(record.undoes).toBe(undone.recordId);
        } catch (error) {
          if (!(error instanceof UndoRefusedError)) throw error;
          refused = true;
        }
        undoChecks.push({ undone, refused, later });
        break;
      }
    }
  }
  return { store, changes, undoChecks };
}

const RUNS = { numRuns: 300, seed: 20261213 } as const;

describe('change records over generated sequences', () => {
  it("a Place's state equals its snapshot plus its applied records", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArbitrary, { maxLength: 40 }), async (steps) => {
        const { store, changes } = await play(steps);
        for (const placeId of PLACES) {
          expect(
            sameState(stateFromRecords(await changes.history(placeId)), store.stateOf(placeId)),
          ).toBe(true);
        }
      }),
      RUNS,
    );
  });

  it('undo restores the earlier value, and is refused exactly when a later record changed it', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArbitrary, { maxLength: 40 }), async (steps) => {
        const { undoChecks } = await play(steps);
        for (const check of undoChecks) expect(check.refused).toBe(check.later);
      }),
      RUNS,
    );
  });

  it('keeps at most one open Proposed Change per Place, attribute and origin', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArbitrary, { maxLength: 40 }), async (steps) => {
        const { store } = await play(steps);
        const open = store
          .allRecords()
          .filter((record) => record.state === 'proposed')
          .map(
            (record) =>
              `${record.placeId} ${attributeChangeOf(record.subject)?.attribute ?? ''} ${originKeyOf(record.origin)}`,
          );
        expect(new Set(open).size).toBe(open.length);
      }),
      RUNS,
    );
  });

  it('never changes automatically an attribute a Curator set', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArbitrary, { maxLength: 40 }), async (steps) => {
        const { store } = await play(steps);
        const byCurator = new Set<string>();
        for (const record of store.allRecords()) {
          const change = attributeChangeOf(record.subject);
          if (change === null) continue;
          const key = `${record.placeId} ${change.attribute}`;
          if (record.state === 'applied') expect(byCurator.has(key)).toBe(false);
          if (record.state === 'accepted') byCurator.add(key);
        }
      }),
      RUNS,
    );
  });

  it('does not propose a value its origin said last, whatever became of it', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArbitrary, { maxLength: 40 }), async (steps) => {
        const { store } = await play(steps);
        const said = new Map<string, string>();
        for (const record of store.allRecords()) {
          const change = attributeChangeOf(record.subject);
          if (change === null || record.origin.kind === 'curator') continue;
          // A record accepted as a new one copies a stale proposal: it is not the origin speaking again.
          if (record.state === 'accepted') continue;
          const key = `${record.placeId} ${change.attribute} ${originKeyOf(record.origin)}`;
          const value = JSON.stringify(change.to);
          expect(said.get(key)).not.toBe(value);
          said.set(key, value);
        }
      }),
      RUNS,
    );
  });
});

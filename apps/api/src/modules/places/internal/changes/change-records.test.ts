import type { ChangeEvidence, ChangeOrigin } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import {
  ChangedPlaceNotFoundError,
  ChangeRecordNotFoundError,
  ChangeRecords,
  decideOffer,
  NotProposedError,
  type OfferPlace,
  stateFromRecords,
  UndoRefusedError,
} from './change-records.ts';
import { InMemoryChangeStore } from './testing/in-memory-change-store.ts';

const MAP: ChangeOrigin = { kind: 'source', sourceId: 'map' };
const WIKIDATA: ChangeOrigin = { kind: 'source', sourceId: 'wikidata' };
const CURATOR = { curatorId: 'curator-1' };

function evidence(recordId: string): ChangeEvidence {
  return {
    kind: 'source',
    recordId,
    snapshotId: null,
    revision: null,
    upstreamDate: null,
    retrievedOn: '2030-01-01',
  };
}

const ANYWHERE: OfferPlace = { protected: false, openedArea: false };
const OPENED: OfferPlace = { protected: false, openedArea: true };

async function townWithOnePlace(): Promise<{
  store: InMemoryChangeStore;
  changes: ChangeRecords;
}> {
  const store = new InMemoryChangeStore();
  const changes = new ChangeRecords(store);
  await changes.created(
    '1',
    { kindId: 'venue', typicalVisitSeconds: 1800, status: 'open', manual: false },
    MAP,
    evidence('node/1'),
    { adopted: false },
  );
  return { store, changes };
}

describe('change records of a Place', () => {
  it('a Curator edit, then its undo, leaves the Place as it was, with both in its history', async () => {
    const { store, changes } = await townWithOnePlace();
    const before = store.stateOf('1');

    const edit = await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    expect(store.stateOf('1')['typicalVisitSeconds']).toBe(2700);
    expect(edit.state).toBe('accepted');

    const undo = await changes.undo(edit.recordId, CURATOR);
    expect(store.stateOf('1')).toEqual(before);
    expect(undo.undoes).toBe(edit.recordId);

    const history = await changes.history('1');
    expect(history.map((record) => record.subject.kind)).toEqual([
      'created',
      'attribute',
      'attribute',
    ]);
    expect(stateFromRecords(history)).toEqual(store.stateOf('1'));
  });

  it('refuses an undo once a later record changed the same attribute', async () => {
    const { changes } = await townWithOnePlace();
    const first = await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    const second = await changes.edit('1', 'typicalVisitSeconds', 3600, CURATOR);

    await expect(changes.undo(first.recordId, CURATOR)).rejects.toThrow(UndoRefusedError);
    await expect(changes.undo(first.recordId, CURATOR)).rejects.toMatchObject({
      reason: 'changed-since',
      laterRecordId: second.recordId,
    });
    // A change of another attribute does not stand in the way.
    await changes.edit('1', 'manual', true, CURATOR);
    await expect(changes.undo(second.recordId, CURATOR)).resolves.toMatchObject({
      undoes: second.recordId,
    });
  });

  it('marks the attribute as set and last confirmed by the record that applied it', async () => {
    const { store, changes } = await townWithOnePlace();
    const [created] = await changes.history('1');
    expect(store.referencesOf('1', 'typicalVisitSeconds')).toEqual({
      setBy: created?.recordId,
      confirmedBy: created?.recordId,
    });

    const edit = await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    expect(store.referencesOf('1', 'typicalVisitSeconds')).toEqual({
      setBy: edit.recordId,
      confirmedBy: edit.recordId,
    });
  });

  it('renews "last confirmed" only when the confirming origin says what the Place holds', async () => {
    const { store, changes } = await townWithOnePlace();
    const edit = await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);

    // The map still says 1800: no confirmation of the Curator's 2700.
    expect(
      await changes.confirm('1', 'typicalVisitSeconds', 1800, MAP, evidence('node/1')),
    ).toBeNull();
    expect(store.referencesOf('1', 'typicalVisitSeconds').confirmedBy).toBe(edit.recordId);

    const confirmation = await changes.confirm(
      '1',
      'typicalVisitSeconds',
      2700,
      MAP,
      evidence('node/1'),
    );
    expect(store.referencesOf('1', 'typicalVisitSeconds')).toEqual({
      setBy: edit.recordId,
      confirmedBy: confirmation?.recordId,
    });
  });

  it('keeps one open Proposed Change per Place, attribute and origin: a newer one supersedes it', async () => {
    const { changes } = await townWithOnePlace();
    await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);

    expect(
      await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
        place: ANYWHERE,
      }),
    ).toBe('proposed');
    expect(
      await changes.offer('1', 'typicalVisitSeconds', 900, MAP, evidence('node/1'), {
        place: ANYWHERE,
      }),
    ).toBe('proposed');
    expect(
      await changes.offer('1', 'typicalVisitSeconds', 600, WIKIDATA, evidence('Q1'), {
        place: ANYWHERE,
      }),
    ).toBe('proposed');

    const open = await changes.proposed('1');
    // The map's two proposals are one now, and Wikidata's stands beside it.
    expect(open.map((record) => [record.origin, record.subject])).toEqual([
      [MAP, { kind: 'attribute', attribute: 'typicalVisitSeconds', from: 2700, to: 900 }],
      [WIKIDATA, { kind: 'attribute', attribute: 'typicalVisitSeconds', from: 2700, to: 600 }],
    ]);
    const superseded = (await changes.history('1')).find((record) => record.state === 'superseded');
    expect(superseded?.supersededBy).toBe(open[0]?.recordId);
  });

  it('does not propose a rejected value again after an unrelated change at its origin, and does when its value changes', async () => {
    const { changes } = await townWithOnePlace();
    await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
      place: ANYWHERE,
    });
    const [proposal] = await changes.proposed('1');
    await changes.reject(proposal?.recordId ?? '', CURATOR);

    // The map's record changes elsewhere — its hours — and says 1200 again.
    await changes.offer('1', 'status', 'open', MAP, evidence('node/1'), { place: ANYWHERE });
    expect(
      await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
        place: ANYWHERE,
      }),
    ).toBe('unchanged');
    expect(await changes.proposed('1')).toEqual([]);

    // Its value of the attribute changes: that is proposed.
    expect(
      await changes.offer('1', 'typicalVisitSeconds', 900, MAP, evidence('node/1'), {
        place: ANYWHERE,
      }),
    ).toBe('proposed');
    // And back to the rejected value: that is a change of its value too.
    expect(
      await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
        place: ANYWHERE,
      }),
    ).toBe('proposed');
  });

  it('accepts a Proposed Change, and a stale one as a new record from the current value', async () => {
    const { store, changes } = await townWithOnePlace();
    await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
      place: ANYWHERE,
    });
    const [proposal] = await changes.proposed('1');
    // The attribute changes after it was proposed.
    await changes.edit('1', 'typicalVisitSeconds', 3000, CURATOR);

    const accepted = await changes.accept(proposal?.recordId ?? '', CURATOR);
    expect(accepted.recordId).not.toBe(proposal?.recordId);
    expect(accepted.subject).toEqual({
      kind: 'attribute',
      attribute: 'typicalVisitSeconds',
      from: 3000,
      to: 1200,
    });
    expect((await store.record(proposal?.recordId ?? ''))?.state).toBe('superseded');
    expect(stateFromRecords(await changes.history('1'))).toEqual(store.stateOf('1'));
    await expect(changes.accept(proposal?.recordId ?? '', CURATOR)).rejects.toThrow(
      NotProposedError,
    );
  });

  it("edits and accepts: the Curator's value applies, and the proposed one is not proposed again", async () => {
    const { store, changes } = await townWithOnePlace();
    await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
      place: ANYWHERE,
    });
    const [proposal] = await changes.proposed('1');

    const edited = await changes.editAndAccept(proposal?.recordId ?? '', 1500, CURATOR);
    expect(store.stateOf('1')['typicalVisitSeconds']).toBe(1500);
    expect(await store.record(proposal?.recordId ?? '')).toMatchObject({
      state: 'rejected',
      supersededBy: edited.recordId,
    });
    expect(
      await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
        place: ANYWHERE,
      }),
    ).toBe('unchanged');
  });

  it('says when a record or a Place is not there, and refuses to undo what changed nothing or was never applied', async () => {
    const { changes } = await townWithOnePlace();
    await expect(changes.undo('404', CURATOR)).rejects.toThrow(ChangeRecordNotFoundError);
    await expect(changes.accept('404', CURATOR)).rejects.toThrow(ChangeRecordNotFoundError);
    await expect(changes.edit('404', 'manual', true, CURATOR)).rejects.toThrow(
      ChangedPlaceNotFoundError,
    );
    const [created] = await changes.history('1');
    await expect(changes.undo(created?.recordId ?? '', CURATOR)).rejects.toMatchObject({
      reason: 'not-a-change',
    });
    await changes.edit('1', 'typicalVisitSeconds', 2700, CURATOR);
    await changes.offer('1', 'typicalVisitSeconds', 1200, MAP, evidence('node/1'), {
      place: ANYWHERE,
    });
    const [proposal] = await changes.proposed('1');
    await expect(changes.undo(proposal?.recordId ?? '', CURATOR)).rejects.toMatchObject({
      reason: 'not-applied',
    });
  });

  it('writes a closure as such, and its undo as a reopening', async () => {
    const { store, changes } = await townWithOnePlace();
    const closed = await changes.edit('1', 'status', 'permanently-closed', CURATOR);
    expect(closed.subject).toEqual({ kind: 'closed', from: 'open', to: 'permanently-closed' });
    const reopened = await changes.undo(closed.recordId, CURATOR);
    expect(reopened.subject).toEqual({ kind: 'reopened', from: 'permanently-closed', to: 'open' });
    expect(store.stateOf('1')['status']).toBe('open');
  });
});

describe('what a value offered by a Source does (ADR-0031, point 11)', () => {
  const holding = (value: unknown) => ({
    value: value as never,
    setBy: '1',
    confirmedBy: '1',
  });
  const by = (origin: string, byCurator = false) => ({ origin, byCurator });

  it('fills an attribute that holds nothing', () => {
    expect(
      decideOffer(
        { attribute: 'name:en', holding: holding(null), setBy: null, origin: 'source:map' },
        OPENED,
      ),
    ).toBe('apply');
  });

  it('never changes what a Curator set: it proposes', () => {
    for (const place of [ANYWHERE, OPENED]) {
      expect(
        decideOffer(
          {
            attribute: 'typicalVisitSeconds',
            holding: holding(1),
            setBy: by('curator', true),
            origin: 'source:map',
          },
          place,
        ),
      ).toBe('propose');
      expect(
        decideOffer(
          {
            attribute: 'typicalVisitSeconds',
            holding: holding(1),
            setBy: by('source:map', true),
            origin: 'source:map',
          },
          place,
        ),
      ).toBe('propose');
    }
  });

  it('applies what the Source that supplied the value says, except a change of what a protected Place or one in an opened area is', () => {
    const fromMap = { holding: holding('open'), setBy: by('source:map'), origin: 'source:map' };
    expect(decideOffer({ attribute: 'typicalVisitSeconds', ...fromMap }, OPENED)).toBe('apply');
    expect(decideOffer({ attribute: 'status', ...fromMap }, ANYWHERE)).toBe('apply');
    expect(decideOffer({ attribute: 'status', ...fromMap }, OPENED)).toBe('propose');
    expect(
      decideOffer({ attribute: 'kindId', ...fromMap }, { protected: true, openedArea: false }),
    ).toBe('propose');
  });

  it("lets two origins that disagree be: the Curator's in an opened area, the current value elsewhere", () => {
    for (const setBy of [by('source:wikidata'), null]) {
      const situation = { attribute: 'tags', holding: holding({}), setBy, origin: 'source:map' };
      expect(decideOffer(situation, OPENED)).toBe('propose');
      expect(decideOffer(situation, ANYWHERE)).toBe('keep');
    }
  });
});

import {
  type JournalBatch,
  type JournalEnvelope,
  journalAcknowledgementSchema,
  ROUTES_JOURNAL_STREAM,
} from '@promenade/contracts';
import { routeEntryEnvelope } from '@promenade/contracts/testing';
import { describe, expect, it } from 'vitest';

import type { UnitOfWork } from '../../../platform/database/index.ts';
import type { JournalEntryHandler } from '../journal.api.ts';
import { JournalIntake } from './journal-intake.ts';
import { MemoryJournal } from './testing/journal-doubles.ts';

/**
 * The intake of ADR-0017, point 2, over memory: per person, device and
 * stream, the entries above the high-water mark are applied in order in one
 * unit of work with advancing the mark, everything else is ignored, and a
 * refusal stops its stream alone. What Postgres does with the same
 * statements is shown by the integration suite of saved Routes.
 */

const PERSON = 'guest-7f3a';
const OTHER_PERSON = 'user-2c91';
const DEVICE = '0f0b5a3c-6d1e-4b7a-9c2d-3e4f5a6b7c8d';
const ROUTE = 'c1a2b3c4-d5e6-4f70-8192-a3b4c5d6e7f8';
const OUTING_STREAM = 'outing:4b0c2d1e-9f8a-4e7d-8c6b-5a4f3e2d1c0b';

/** "Route renamed" at a sequence number of the stream of saved Routes, or of another stream. */
function renamed(sequence: number, stream = ROUTES_JOURNAL_STREAM): JournalEnvelope {
  return {
    ...routeEntryEnvelope(
      {
        type: 'route.renamed',
        version: 1,
        payload: { routeId: ROUTE, name: `Walk ${sequence}`, renamedAt: 1_800_000_000 + sequence },
      },
      DEVICE,
      sequence,
    ),
    stream,
  };
}

/** "Route deleted" at a sequence number of the stream of saved Routes. */
function deleted(sequence: number): JournalEnvelope {
  return routeEntryEnvelope(
    { type: 'route.deleted', version: 1, payload: { routeId: ROUTE, deletedAt: 1_800_000_000 } },
    DEVICE,
    sequence,
  );
}

const batch = (...entries: JournalEnvelope[]): JournalBatch => ({ entries });

interface Stage {
  readonly memory: MemoryJournal;
  readonly intake: JournalIntake;
}

/**
 * An intake whose renames and deletes are applied by a handler of the test,
 * which records `<type> <sequence>` — or refuses or throws where `refuse` and
 * `fail` say so.
 */
function stage(
  options: {
    readonly refuse?: (entry: JournalEnvelope['sequence']) => boolean;
    readonly fail?: (entry: JournalEnvelope['sequence']) => boolean;
  } = {},
): Stage {
  const memory = new MemoryJournal();
  const intake = new JournalIntake(
    memory.unitOfWork as unknown as UnitOfWork,
    memory.marks,
    memory.identity,
  );
  const handler: JournalEntryHandler<'route.renamed' | 'route.deleted'> = (tx, entry, context) => {
    if (options.fail?.(context.sequence) === true) {
      memory.record(tx, `${entry.type} ${context.sequence} half-done`);
      return Promise.reject(new Error('The handler failed.'));
    }
    if (options.refuse?.(context.sequence) === true) {
      return Promise.resolve({ applied: false, code: 'planning.route-unknown' });
    }
    memory.record(tx, `${entry.type} ${context.sequence}`);
    return Promise.resolve({ applied: true });
  };
  intake.registerHandler('route.renamed', handler);
  intake.registerHandler('route.deleted', handler);
  return { memory, intake };
}

describe('the journal intake applies each entry exactly once', () => {
  it('applies the entries of a stream in order and acknowledges the last one applied', async () => {
    const { memory, intake } = stage();

    const acknowledgement = await intake.accept(PERSON, batch(renamed(1), deleted(2), renamed(3)));

    expect(journalAcknowledgementSchema.parse(acknowledgement)).toEqual({
      streams: [{ stream: ROUTES_JOURNAL_STREAM, appliedThrough: 3, refused: null }],
    });
    expect(memory.state.applied).toEqual(['route.renamed 1', 'route.deleted 2', 'route.renamed 3']);
    expect(memory.markOf(PERSON, DEVICE, ROUTES_JOURNAL_STREAM)).toBe(3);
  });

  it('sending the same batch twice changes nothing the second time, and acknowledges the same', async () => {
    const { memory, intake } = stage();
    const sent = batch(renamed(1), deleted(2), renamed(3, OUTING_STREAM));

    const first = await intake.accept(PERSON, sent);
    const before = structuredClone(memory.state);
    const second = await intake.accept(PERSON, sent);

    expect(second).toEqual(first);
    expect(memory.state).toEqual(before);
  });

  it('ignores what lies at or below the mark and applies what lies above it, gaps and all', async () => {
    const { memory, intake } = stage();
    await intake.accept(PERSON, batch(renamed(1), renamed(2)));

    // The acknowledgement of 1 and 2 was lost; 2 comes again with what was written after it.
    const acknowledgement = await intake.accept(PERSON, batch(renamed(2), renamed(5), renamed(9)));

    expect(acknowledgement.streams).toEqual([
      { stream: ROUTES_JOURNAL_STREAM, appliedThrough: 9, refused: null },
    ]);
    expect(memory.state.applied).toEqual([
      'route.renamed 1',
      'route.renamed 2',
      'route.renamed 5',
      'route.renamed 9',
    ]);
  });

  it('acknowledges a batch it has wholly applied before with the mark, and runs no handler', async () => {
    const { memory, intake } = stage();
    await intake.accept(PERSON, batch(renamed(1), renamed(2), renamed(3)));

    const late = await intake.accept(PERSON, batch(renamed(1), renamed(2)));

    expect(late.streams).toEqual([
      { stream: ROUTES_JOURNAL_STREAM, appliedThrough: 3, refused: null },
    ]);
    expect(memory.state.applied).toHaveLength(3);
  });

  it('keeps a mark per person, device and stream: another person on the same device starts from nothing', async () => {
    const { memory, intake } = stage();
    await intake.accept(PERSON, batch(renamed(1), renamed(2), renamed(1, OUTING_STREAM)));

    const other = await intake.accept(OTHER_PERSON, batch(renamed(2)));

    expect(other.streams).toEqual([
      { stream: ROUTES_JOURNAL_STREAM, appliedThrough: 2, refused: null },
    ]);
    expect(memory.markOf(PERSON, DEVICE, ROUTES_JOURNAL_STREAM)).toBe(2);
    expect(memory.markOf(PERSON, DEVICE, OUTING_STREAM)).toBe(1);
    expect(memory.markOf(OTHER_PERSON, DEVICE, ROUTES_JOURNAL_STREAM)).toBe(2);
    expect(memory.state.applied).toEqual([
      'route.renamed 1',
      'route.renamed 2',
      'route.renamed 1',
      'route.renamed 2',
    ]);
  });

  it('takes each stream in a unit of work of its own, in the order the streams first appear', async () => {
    const { memory, intake } = stage();

    const acknowledgement = await intake.accept(
      PERSON,
      batch(renamed(1, OUTING_STREAM), renamed(1), renamed(2, OUTING_STREAM), renamed(2)),
    );

    expect(memory.units).toBe(2);
    expect(acknowledgement.streams.map((stream) => stream.stream)).toEqual([
      OUTING_STREAM,
      ROUTES_JOURNAL_STREAM,
    ]);
    expect(acknowledgement.streams.map((stream) => stream.appliedThrough)).toEqual([2, 2]);
  });
});

describe('an entry the intake cannot apply stops its stream there, and only its stream', () => {
  it('commits the entries before a refused one, names it, and holds back the ones after it', async () => {
    const { memory, intake } = stage({ refuse: (sequence) => sequence === 3 });

    const acknowledgement = await intake.accept(
      PERSON,
      batch(renamed(1), renamed(2), renamed(3), renamed(4), renamed(1, OUTING_STREAM)),
    );

    expect(acknowledgement.streams).toEqual([
      {
        stream: ROUTES_JOURNAL_STREAM,
        appliedThrough: 2,
        refused: { sequence: 3, code: 'planning.route-unknown' },
      },
      { stream: OUTING_STREAM, appliedThrough: 1, refused: null },
    ]);
    expect(memory.state.applied).toEqual(['route.renamed 1', 'route.renamed 2', 'route.renamed 1']);
    expect(memory.markOf(PERSON, DEVICE, ROUTES_JOURNAL_STREAM)).toBe(2);
  });

  it('answers a type the server does not know with journal.entry-kind-unhandled', async () => {
    const { memory, intake } = stage();
    const visit = {
      ...renamed(2),
      type: 'outing.visit-recorded',
      payload: { placeId: 'fountain' },
    };

    const acknowledgement = await intake.accept(PERSON, batch(renamed(1), visit, renamed(3)));

    expect(acknowledgement.streams).toEqual([
      {
        stream: ROUTES_JOURNAL_STREAM,
        appliedThrough: 1,
        refused: { sequence: 2, code: 'journal.entry-kind-unhandled' },
      },
    ]);
    expect(memory.state.applied).toEqual(['route.renamed 1']);
  });

  it('answers a known type with no handler yet with journal.entry-kind-unhandled, and applies it once one is registered', async () => {
    const { memory, intake } = stage();
    const created = routeEntryEnvelope(
      {
        type: 'route.version-created',
        version: 1,
        payload: {
          routeId: ROUTE,
          versionId: '5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a',
          parentVersionId: null,
          createdAt: 1_800_000_000,
          requestId: '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d',
          optionNumber: 0,
        },
      },
      DEVICE,
      1,
    );

    const before = await intake.accept(PERSON, batch(created));
    intake.registerHandler('route.version-created', (tx, entry) => {
      memory.record(tx, entry.type);
      return Promise.resolve({ applied: true });
    });
    const after = await intake.accept(PERSON, batch(created));

    expect(before.streams[0]?.refused).toEqual({
      sequence: 1,
      code: 'journal.entry-kind-unhandled',
    });
    expect(after.streams[0]).toEqual({
      stream: ROUTES_JOURNAL_STREAM,
      appliedThrough: 1,
      refused: null,
    });
    expect(memory.state.applied).toEqual(['route.version-created']);
  });

  it('answers a version of a known type it does not know with journal.entry-version-unknown', async () => {
    const { memory, intake } = stage();

    const acknowledgement = await intake.accept(PERSON, batch({ ...renamed(1), version: 2 }));

    expect(acknowledgement.streams[0]?.refused).toEqual({
      sequence: 1,
      code: 'journal.entry-version-unknown',
    });
    expect(memory.state.applied).toEqual([]);
    expect(memory.markOf(PERSON, DEVICE, ROUTES_JOURNAL_STREAM)).toBe(0);
  });

  it.each([
    ['latitude and longitude', { latitude: 53.9, longitude: 27.56 }],
    ['a location', { location: { latitude: 53.9, longitude: 27.56 } }],
    ['coordinates', { coordinates: [27.56, 53.9] }],
    ['a position', { position: [27.56, 53.9] }],
  ])(
    'an entry with a coordinate-like field is refused by the schema: %s',
    async (_name, coordinate) => {
      const { memory, intake } = stage();
      const entry = renamed(1);

      const acknowledgement = await intake.accept(
        PERSON,
        batch({ ...entry, payload: { ...entry.payload, ...coordinate } }),
      );

      expect(acknowledgement.streams[0]?.refused).toEqual({
        sequence: 1,
        code: 'journal.entry-invalid',
      });
      expect(memory.state.applied).toEqual([]);
    },
  );

  it('rolls the whole stream back, mark included, when a handler throws; the batch fails and can be sent again', async () => {
    let failing = true;
    const { memory, intake } = stage({ fail: (sequence) => failing && sequence === 2 });
    const sent = batch(renamed(1), renamed(2), renamed(3));

    await expect(intake.accept(PERSON, sent)).rejects.toThrow('The handler failed.');
    expect(memory.state.applied).toEqual([]);
    expect(memory.markOf(PERSON, DEVICE, ROUTES_JOURNAL_STREAM)).toBe(0);
    expect(memory.state.persons).toEqual([]);

    failing = false;
    const acknowledgement = await intake.accept(PERSON, sent);

    expect(acknowledgement.streams[0]?.appliedThrough).toBe(3);
    expect(memory.state.applied).toEqual(['route.renamed 1', 'route.renamed 2', 'route.renamed 3']);
  });
});

describe('the record of the person (ADR-0019, point 1)', () => {
  it('is made in the unit of work of the first entry the intake applies', async () => {
    const { memory, intake } = stage();

    await intake.accept(PERSON, batch(renamed(1), renamed(2)));
    await intake.accept(PERSON, batch(renamed(3)));

    expect(memory.state.persons).toEqual([PERSON]);
  });

  it('is not made for a batch of which nothing is applied', async () => {
    const { memory, intake } = stage({ refuse: () => true });

    await intake.accept(PERSON, batch(renamed(1), { ...renamed(2), version: 9 }));

    expect(memory.state.persons).toEqual([]);
  });
});

describe('handlers', () => {
  it('a type has one owner: a second handler for it is refused', () => {
    const { intake } = stage();

    expect(() => {
      intake.registerHandler('route.renamed', () => Promise.resolve({ applied: true }));
    }).toThrow('already have a handler');
    expect(intake.handledTypes()).toEqual(['route.renamed', 'route.deleted']);
  });
});

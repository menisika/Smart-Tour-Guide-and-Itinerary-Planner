import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { errorCodes } from './errors.ts';
import {
  journalAcknowledgementSchema,
  journalBatchSchema,
  journalEntryPayloadSchemas,
  journalEntryTypes,
  journalEnvelopeSchema,
  journalErrorCodes,
  type KnownJournalEntry,
  MAX_JOURNAL_BATCH_ENTRIES,
  readJournalEntry,
} from './journal.ts';
import { ROUTES_JOURNAL_STREAM, type RouteEntry, savedRouteErrorCodes } from './saved-routes.ts';
import { routeEntryArbitrary, routeEntryEnvelope, sampleRouteEntries } from './testing/index.ts';

const DEVICE = '0f0b5a3c-6d1e-4b7a-9c2d-3e4f5a6b7c8d';
const OTHER_DEVICE = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ROUTE = 'c1a2b3c4-d5e6-4f70-8192-a3b4c5d6e7f8';

const renamed = (sequence: number, stream = ROUTES_JOURNAL_STREAM, deviceId = DEVICE) => ({
  ...routeEntryEnvelope(
    {
      type: 'route.renamed',
      version: 1,
      payload: { routeId: ROUTE, name: `Walk ${sequence}`, renamedAt: 1_800_000_000 + sequence },
    },
    deviceId,
    sequence,
  ),
  stream,
});

/** Every type and version of entry the server accepts, with its payload schema. */
const everyPayloadSchema = journalEntryTypes.flatMap((type) =>
  Object.entries(journalEntryPayloadSchemas[type]).map(([version, schema]) => ({
    name: `${type} v${version}`,
    schema: schema as z.ZodType,
  })),
);

type JsonSchema = Readonly<Record<string, unknown>>;

/** Every property name and every number type anywhere in a JSON Schema. */
function walk(schema: unknown, found: { names: string[]; numbers: number }): void {
  if (Array.isArray(schema)) {
    for (const item of schema) walk(item, found);
    return;
  }
  if (typeof schema !== 'object' || schema === null) return;
  const node = schema as JsonSchema;
  if (node['type'] === 'number') found.numbers += 1;
  const properties = node['properties'];
  if (typeof properties === 'object' && properties !== null) {
    found.names.push(...Object.keys(properties));
  }
  for (const value of Object.values(node)) walk(value, found);
}

/** A name a field holding a position would have. */
const POSITIONAL = /lat|lon|lng|coord|position|location|point|geo|line/i;

describe('the entries of the journal', () => {
  it.each(everyPayloadSchema)(
    'has no field that can hold a coordinate: $name is strict, every number whole, no name of a position',
    ({ schema }) => {
      const found = { names: [] as string[], numbers: 0 };
      walk(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }), found);

      expect(found.numbers).toBe(0);
      expect(found.names.filter((name) => POSITIONAL.test(name))).toEqual([]);
      expect(found.names.length).toBeGreaterThan(0);
    },
  );

  it('has no field that can hold a coordinate in the envelope either', () => {
    const found = { names: [] as string[], numbers: 0 };
    walk(z.toJSONSchema(journalEnvelopeSchema, { io: 'input', unrepresentable: 'any' }), found);

    expect(found.numbers).toBe(0);
    expect(found.names.filter((name) => POSITIONAL.test(name))).toEqual([]);
    expect(
      journalEnvelopeSchema.safeParse({ ...renamed(1), latitude: 53, longitude: 27 }).success,
    ).toBe(false);
  });

  it('reads every entry about saved Routes by the schema of its type and version', () => {
    fc.assert(
      fc.property(routeEntryArbitrary, (entry) => {
        const envelope = journalEnvelopeSchema.parse(
          JSON.parse(JSON.stringify(routeEntryEnvelope(entry, DEVICE, 1))),
        );
        expect(readJournalEntry(envelope)).toEqual({ ok: true, entry });
      }),
      { numRuns: 300 },
    );
  });

  it('reads an entry as the type a client writes it with, and the other way round', () => {
    // Compiles only while the registry and the entries a client writes agree.
    const written: RouteEntry[] = sampleRouteEntries(3, 20);
    const known: KnownJournalEntry[] = written;
    const back: RouteEntry[] = known;

    for (const entry of back) expect(readJournalEntry(entry)).toEqual({ ok: true, entry });
  });

  it('refuses an entry with a coordinate-like field by the schema of its type', () => {
    fc.assert(
      fc.property(routeEntryArbitrary, (entry) => {
        const payload = { ...entry.payload, latitude: 53.9, longitude: 27.56 };
        expect(readJournalEntry({ ...entry, payload })).toEqual({
          ok: false,
          code: 'journal.entry-invalid',
        });
      }),
      { numRuns: 100 },
    );
  });

  it('refuses a type it has no handler for, a version it does not know, and a payload off its schema, each by its code', () => {
    const entry = renamed(1);

    expect(readJournalEntry({ ...entry, type: 'visit.recorded' })).toEqual({
      ok: false,
      code: 'journal.entry-kind-unhandled',
    });
    // A name that an object has without being a type of entry.
    expect(readJournalEntry({ ...entry, type: 'constructor.of' })).toEqual({
      ok: false,
      code: 'journal.entry-kind-unhandled',
    });
    expect(readJournalEntry({ ...entry, version: 2 })).toEqual({
      ok: false,
      code: 'journal.entry-version-unknown',
    });
    expect(readJournalEntry({ ...entry, payload: { ...entry.payload, renamedAt: 1.5 } })).toEqual({
      ok: false,
      code: 'journal.entry-invalid',
    });
  });

  it('refuses a name a person could not have typed as one line', () => {
    const entry = renamed(1);
    const named = (name: unknown) =>
      readJournalEntry({ ...entry, payload: { ...entry.payload, name } }).ok;

    expect(named('Evening by the river')).toBe(true);
    expect(named(null)).toBe(true);
    expect(named('')).toBe(false);
    expect(named(' padded')).toBe(false);
    expect(named('two\nlines')).toBe(false);
    expect(named('x'.repeat(101))).toBe(false);
  });
});

describe('a batch of the journal', () => {
  it('carries the entries of several streams of one device, interleaved, each in order', () => {
    const batch = { entries: [renamed(4), renamed(1, 'outing:abc'), renamed(5), renamed(9)] };
    expect(journalBatchSchema.safeParse(batch).success).toBe(true);
  });

  it('refuses entries of two devices', () => {
    const batch = { entries: [renamed(1), renamed(2, ROUTES_JOURNAL_STREAM, OTHER_DEVICE)] };
    expect(journalBatchSchema.safeParse(batch).success).toBe(false);
  });

  it('refuses a stream whose numbers repeat or go back', () => {
    expect(journalBatchSchema.safeParse({ entries: [renamed(2), renamed(2)] }).success).toBe(false);
    expect(journalBatchSchema.safeParse({ entries: [renamed(3), renamed(2)] }).success).toBe(false);
  });

  it(`refuses an empty batch and one of more than ${MAX_JOURNAL_BATCH_ENTRIES} entries`, () => {
    const entries = Array.from({ length: MAX_JOURNAL_BATCH_ENTRIES + 1 }, (_, index) =>
      renamed(index + 1),
    );
    expect(journalBatchSchema.safeParse({ entries: [] }).success).toBe(false);
    expect(journalBatchSchema.safeParse({ entries: entries.slice(1) }).success).toBe(true);
    expect(journalBatchSchema.safeParse({ entries }).success).toBe(false);
  });

  it('refuses a stream or a type that is not a name, and a sequence that is not a whole number from 1', () => {
    expect(journalEnvelopeSchema.safeParse({ ...renamed(1), stream: 'Routes' }).success).toBe(
      false,
    );
    expect(journalEnvelopeSchema.safeParse({ ...renamed(1), type: 'renamed' }).success).toBe(false);
    expect(journalEnvelopeSchema.safeParse({ ...renamed(1), sequence: 0 }).success).toBe(false);
    expect(journalEnvelopeSchema.safeParse({ ...renamed(1), sequence: 1.5 }).success).toBe(false);
  });
});

describe('the acknowledgement', () => {
  it('names each stream once, and keeps a code of refusal it does not know', () => {
    const stream = (name: string) => ({
      stream: name,
      appliedThrough: 3,
      refused: { sequence: 4, code: 'feedback.something-new' },
    });

    expect(journalAcknowledgementSchema.safeParse({ streams: [stream('routes')] }).success).toBe(
      true,
    );
    expect(
      journalAcknowledgementSchema.safeParse({ streams: [stream('routes'), stream('routes')] })
        .success,
    ).toBe(false);
  });
});

describe('the registry of error codes', () => {
  it('holds the codes of the journal and of saved Routes, each once', () => {
    expect(errorCodes).toEqual(expect.arrayContaining([...journalErrorCodes]));
    expect(errorCodes).toEqual(expect.arrayContaining([...savedRouteErrorCodes]));
    expect(new Set(errorCodes).size).toBe(errorCodes.length);
  });
});

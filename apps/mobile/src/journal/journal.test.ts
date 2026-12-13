/// <reference types="node" />
import {
  journalAcknowledgementSchema,
  journalBatchSchema,
  journalEntryTypes,
  journalEntryPayloadSchemas,
  type JournalAcknowledgement,
  type JournalBatch,
  type JournalSqlDatabase,
  type JournalTransport,
  type JournalSendReport,
  type JournalTransportAnswer,
} from '@promenade/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrate } from '../storage/migrate';
import { migrations } from '../storage/migrations';
import { openNodeDatabase } from '../storage/testing/node-sqlite';

import { appendJournalEntry, JournalEntryRefusedError } from './append';
import { backoffDelay, startJournalScheduler, thenWhenAcknowledged } from './scheduler';
import { sendJournal } from './send';
import { createJournalTransport } from './transport';

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

type Database = ReturnType<typeof openNodeDatabase>;

let database: Database;

beforeEach(async () => {
  database = openNodeDatabase();
  await migrate(database, migrations);
});
afterEach(() => {
  database.close();
});

const note = (n: number) => ({ routeId: `r${n}`, n });
/** An entry of an unknown type: written as it is, and a server refuses it by itself. */
async function write(stream: string, count: number, type = 'test.thing') {
  for (let i = 1; i <= count; i += 1) {
    await database.withTransactionAsync(async () => {
      await appendJournalEntry(database, {
        stream,
        outingId: null,
        type,
        version: 1,
        payload: note(i),
      });
    });
  }
}

const entries = () =>
  database.getAllAsync<{ stream: string; sequence: number; refused_code: string | null }>(
    'SELECT stream, sequence, refused_code FROM journal_entry ORDER BY stream, sequence',
    [],
  );

/**
 * A server with the high-water mark of the rule: applies what lies above it
 * in order, answers where each stream stands, and can refuse an entry.
 */
function fakeServer(refuse: (stream: string, sequence: number) => string | null = () => null) {
  const marks = new Map<string, number>();
  const applied: string[] = [];
  const answer = (batch: JournalBatch): JournalAcknowledgement => {
    const streams = new Map<
      string,
      { appliedThrough: number; refused: { sequence: number; code: string } | null }
    >();
    for (const entry of batch.entries) {
      const state = streams.get(entry.stream) ?? {
        appliedThrough: marks.get(entry.stream) ?? 0,
        refused: null,
      };
      streams.set(entry.stream, state);
      if (state.refused !== null || entry.sequence <= (marks.get(entry.stream) ?? 0)) continue;
      const code = refuse(entry.stream, entry.sequence);
      if (code !== null) {
        state.refused = { sequence: entry.sequence, code };
        continue;
      }
      marks.set(entry.stream, entry.sequence);
      applied.push(`${entry.stream}#${entry.sequence}`);
      state.appliedThrough = entry.sequence;
    }
    return journalAcknowledgementSchema.parse({
      streams: [...streams].map(([stream, state]) => ({ stream, ...state })),
    });
  };
  return { marks, applied, answer };
}

describe('appendJournalEntry', () => {
  it('numbers each stream from one, keeps numbers after the entries are gone, and carries the device identifier', async () => {
    await write('routes', 2);
    await write('outing:a', 1);
    await database.runAsync('DELETE FROM journal_entry', []);
    await write('routes', 1);
    expect(await entries()).toEqual([{ stream: 'routes', sequence: 3, refused_code: null }]);

    const device = await database.getFirstAsync<{ device_id: string }>(
      'SELECT device_id FROM journal_device',
      [],
    );
    const row = await database.getFirstAsync<{ device_id: string }>(
      'SELECT device_id FROM journal_entry',
      [],
    );
    expect(row?.device_id).toBe(device?.device_id);
  });

  it('is written with the caller rows or not at all', async () => {
    await expect(
      database.withTransactionAsync(async () => {
        await appendJournalEntry(database, {
          stream: 'routes',
          outingId: null,
          type: 'test.thing',
          version: 1,
          payload: {},
        });
        throw new Error('the rows failed');
      }),
    ).rejects.toThrow('the rows failed');
    expect(await entries()).toEqual([]);
    expect(await database.getFirstAsync('SELECT * FROM journal_stream', [])).toBeNull();
  });

  it('refuses a payload of a known type that carries a coordinate, and writes nothing', async () => {
    await expect(
      appendJournalEntry(database, {
        stream: 'routes',
        outingId: null,
        type: 'route.renamed',
        version: 1,
        payload: { routeId: crypto.randomUUID(), name: 'x', renamedAt: 1, lat: 53.9, lon: 27.5 },
      }),
    ).rejects.toBeInstanceOf(JournalEntryRefusedError);
    expect(await entries()).toEqual([]);
  });
});

describe('no entry type can hold a coordinate', () => {
  const coordinate =
    /^(lat|lng|lon|latitude|longitude|coordinates?|position|point|location|geometry|polyline)$/i;
  /** Every field name of every object in a schema, found by walking its definition. */
  const keysOf = (schema: unknown, seen = new Set<unknown>()): string[] => {
    if (typeof schema !== 'object' || schema === null || seen.has(schema)) return [];
    seen.add(schema);
    const keys: string[] = [];
    for (const [name, value] of Object.entries(schema)) {
      if (name === 'shape' && typeof value === 'object' && value !== null) {
        keys.push(...Object.keys(value as object));
      }
      keys.push(...keysOf(value, seen));
    }
    const definition = (schema as { _zod?: { def?: unknown } })._zod?.def;
    if (definition !== undefined) keys.push(...keysOf(definition, seen));
    return keys;
  };
  const isStrict = (schema: { safeParse(value: unknown): { success: boolean } }) => {
    // A strict object refuses a field it does not name, whatever the payload.
    return !schema.safeParse({ __extra__: 1 }).success;
  };

  it.each(journalEntryTypes)(
    '%s names no coordinate in any version, and rejects an extra field',
    (type) => {
      const versions = journalEntryPayloadSchemas[type] as unknown as Record<number, never>;
      for (const schema of Object.values(versions) as Parameters<typeof isStrict>[0][]) {
        expect(keysOf(schema).length).toBeGreaterThan(0);
        expect(keysOf(schema).filter((key) => coordinate.test(key))).toEqual([]);
        expect(isStrict(schema)).toBe(true);
        expect(schema.safeParse({ lat: 1, lon: 2 }).success).toBe(false);
      }
    },
  );
});

describe('sendJournal', () => {
  it('sends in order per stream, interleaves streams, and removes only on acknowledgement', async () => {
    await write('routes', 3);
    await write('outing:a', 2);
    const server = fakeServer();
    const batches: JournalBatch[] = [];
    const transport: JournalTransport = (batch) => {
      batches.push(batch);
      return Promise.resolve({ kind: 'acknowledged', acknowledgement: server.answer(batch) });
    };

    const report = await sendJournal({ database, transport, batchSize: 3 });

    expect(report).toMatchObject({ outcome: 'empty', batches: 2, removed: 5, remaining: 0 });
    for (const batch of batches) expect(journalBatchSchema.safeParse(batch).success).toBe(true);
    expect(must(batches[0]).entries.map((e) => `${e.stream}#${e.sequence}`)).toEqual([
      'outing:a#1',
      'routes#1',
      'outing:a#2',
    ]);
    expect(server.applied.filter((a) => a.startsWith('routes'))).toEqual([
      'routes#1',
      'routes#2',
      'routes#3',
    ]);
  });

  it('keeps everything while there is no answer, and sends the same entries again', async () => {
    await write('routes', 2);
    const seen: number[][] = [];
    const down: JournalTransport = (batch) => {
      seen.push(batch.entries.map((e) => e.sequence));
      return Promise.resolve({ kind: 'unreachable' });
    };
    expect(await sendJournal({ database, transport: down })).toMatchObject({
      outcome: 'unreachable',
      batches: 1,
      removed: 0,
      remaining: 2,
    });
    expect(await sendJournal({ database, transport: down })).toMatchObject({ remaining: 2 });
    expect(seen).toEqual([
      [1, 2],
      [1, 2],
    ]);
  });

  it('survives a fake server that drops, duplicates and reorders acknowledgements: every entry is applied once, in order, none removed unacknowledged', async () => {
    await write('routes', 30);
    await write('outing:a', 30);
    await write('outing:b', 30);
    const server = fakeServer();
    // A deterministic script of misbehaviour, over a long run.
    const stale: JournalAcknowledgement[] = [];
    let call = 0;
    const transport: JournalTransport = (batch) => {
      call += 1;
      const real = server.answer(batch); // the server applied it whatever happens next
      stale.push(real);
      const mode = call % 5;
      let answer: JournalTransportAnswer;
      if (mode === 0)
        answer = { kind: 'unreachable' }; // the acknowledgement is lost
      else if (mode === 1 && stale.length > 1)
        answer = { kind: 'acknowledged', acknowledgement: must(stale[0]) }; // a late one, from long ago
      else if (mode === 2 && stale.length > 2)
        answer = { kind: 'acknowledged', acknowledgement: must(stale[stale.length - 2]) }; // out of order
      else answer = { kind: 'acknowledged', acknowledgement: real }; // and a duplicate of it on the next pass
      return Promise.resolve(answer);
    };

    let remaining = 90;
    for (let pass = 0; pass < 200 && remaining > 0; pass += 1) {
      const before = (await entries()).map((e) => `${e.stream}#${e.sequence}`);
      const report = await sendJournal({ database, transport, batchSize: 7 });
      const after = (await entries()).map((e) => `${e.stream}#${e.sequence}`);
      // Nothing is removed that the server had not applied.
      for (const gone of before.filter((e) => !after.includes(e))) {
        const [stream, sequence] = gone.split('#');
        expect(server.marks.get(must(stream))).toBeGreaterThanOrEqual(Number(sequence));
      }
      remaining = report.remaining;
    }

    expect(remaining).toBe(0);
    expect(server.applied).toHaveLength(90);
    for (const stream of ['routes', 'outing:a', 'outing:b']) {
      const mine = server.applied
        .filter((a) => a.startsWith(`${stream}#`))
        .map((a) => Number(a.split('#')[1]));
      expect(mine).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    }
  });

  it('ends the pass when an acknowledgement moves nothing, instead of asking again at once', async () => {
    await write('routes', 2);
    let calls = 0;
    const transport: JournalTransport = () => {
      calls += 1;
      return Promise.resolve({
        kind: 'acknowledged',
        acknowledgement: { streams: [{ stream: 'routes', appliedThrough: 0, refused: null }] },
      });
    };
    expect(await sendJournal({ database, transport })).toMatchObject({
      outcome: 'unreachable',
      remaining: 2,
    });
    expect(calls).toBe(1);
  });

  it('holds only the stream of a refused entry, records the code, and goes on with the others', async () => {
    await write('routes', 3);
    await write('outing:a', 2);
    const server = fakeServer((stream, sequence) =>
      stream === 'routes' && sequence === 2 ? 'journal.entry-invalid' : null,
    );
    const transport: JournalTransport = (batch) =>
      Promise.resolve({ kind: 'acknowledged', acknowledgement: server.answer(batch) });

    const report = await sendJournal({ database, transport });

    expect(report).toMatchObject({
      outcome: 'held',
      removed: 3,
      remaining: 2,
      held: [{ stream: 'routes', sequence: 2, code: 'journal.entry-invalid' }],
    });
    expect(await entries()).toEqual([
      { stream: 'routes', sequence: 2, refused_code: 'journal.entry-invalid' },
      { stream: 'routes', sequence: 3, refused_code: null },
    ]);
    expect(server.applied).toContain('outing:a#2');
  });

  it('sends a held stream again in the next pass, and applies it when the server now can', async () => {
    await write('routes', 2);
    let refusing = true;
    const server = fakeServer((_s, sequence) =>
      refusing && sequence === 1 ? 'journal.entry-kind-unhandled' : null,
    );
    const transport: JournalTransport = (batch) =>
      Promise.resolve({ kind: 'acknowledged', acknowledgement: server.answer(batch) });
    expect((await sendJournal({ database, transport })).outcome).toBe('held');
    refusing = false;
    expect(await sendJournal({ database, transport })).toMatchObject({
      outcome: 'empty',
      remaining: 0,
    });
    expect(server.applied).toEqual(['routes#1', 'routes#2']);
  });

  it('stops at a batch refused as a whole, naming when to try again', async () => {
    await write('routes', 1);
    const transport: JournalTransport = () =>
      Promise.resolve({ kind: 'refused', code: 'request.too-many', retryAfterSeconds: 30 });
    expect(await sendJournal({ database, transport })).toMatchObject({
      outcome: 'refused',
      remaining: 1,
      refusal: { code: 'request.too-many', retryAfterSeconds: 30 },
    });
  });

  it('stops when the application leaves the foreground, and reports an empty journal as empty', async () => {
    const never: JournalTransport = () => Promise.reject(new Error('must not send'));
    expect(
      (await sendJournal({ database, transport: never, mayContinue: () => false })).outcome,
    ).toBe('empty');
    await write('routes', 1);
    expect(
      await sendJournal({ database, transport: never, mayContinue: () => false }),
    ).toMatchObject({
      outcome: 'stopped',
      batches: 0,
      remaining: 1,
    });
  });

  it('rejects a batch size outside 1 to the maximum', async () => {
    const transport: JournalTransport = () => Promise.resolve({ kind: 'unreachable' });
    await expect(sendJournal({ database, transport, batchSize: 0 })).rejects.toThrow(RangeError);
    await expect(sendJournal({ database, transport, batchSize: 101 })).rejects.toThrow(RangeError);
  });

  it('is typed over the narrow database of the contract', () => {
    const narrow: JournalSqlDatabase = database;
    expect(narrow).toBe(database);
  });
});

describe('createJournalTransport', () => {
  const batch: JournalBatch = { entries: [] };

  it('makes the Guest before sending, and maps the answers', async () => {
    const order: string[] = [];
    const transport = createJournalTransport({
      ensureGuest: () => {
        order.push('guest');
        return Promise.resolve('token');
      },
      send: () => {
        order.push('send');
        return Promise.resolve({ kind: 'ok', data: { streams: [] } });
      },
    });
    expect(await transport(batch)).toEqual({
      kind: 'acknowledged',
      acknowledgement: { streams: [] },
    });
    expect(order).toEqual(['guest', 'send']);
  });

  it('answers unreachable, and throws nothing, when the Guest cannot be made or the send throws', async () => {
    const noGuest = createJournalTransport({
      ensureGuest: () => Promise.reject(new Error('offline')),
      send: () => Promise.reject(new Error('must not send')),
    });
    expect(await noGuest(batch)).toEqual({ kind: 'unreachable' });
    const throwing = createJournalTransport({
      ensureGuest: () => Promise.resolve(null),
      send: () => Promise.reject(new Error('boom')),
    });
    expect(await throwing(batch)).toEqual({ kind: 'unreachable' });
  });

  it('passes a refusal through', async () => {
    const transport = createJournalTransport({
      ensureGuest: () => Promise.resolve(null),
      send: () =>
        Promise.resolve({
          kind: 'refused',
          code: 'client.update-required',
          retryAfterSeconds: null,
        }),
    });
    expect(await transport(batch)).toEqual({
      kind: 'refused',
      code: 'client.update-required',
      retryAfterSeconds: null,
    });
  });
});

describe('the scheduler', () => {
  const report = (
    outcome: 'empty' | 'unreachable' | 'held' | 'stopped' | 'refused',
    retry: number | null = null,
  ) => ({
    outcome,
    batches: 1,
    removed: 0,
    remaining: 1,
    held: [],
    refusal: outcome === 'refused' ? { code: 'request.too-many', retryAfterSeconds: retry } : null,
  });

  function harness(outcomes: ReturnType<typeof report>[], foreground = true) {
    const timers: { action: () => void; ms: number; live: boolean }[] = [];
    let active = foreground;
    let listener: (f: boolean) => void = () => undefined;
    let passes = 0;
    let concurrent = 0;
    let most = 0;
    const scheduler = startJournalScheduler({
      pass: async () => {
        concurrent += 1;
        most = Math.max(most, concurrent);
        passes += 1;
        await Promise.resolve();
        concurrent -= 1;
        return must(outcomes[Math.min(passes - 1, outcomes.length - 1)]);
      },
      foreground: {
        isForeground: () => active,
        subscribe: (l) => {
          listener = l;
          return () => undefined;
        },
      },
      setTimer: (action, ms) => {
        const timer = { action, ms, live: true };
        timers.push(timer);
        return timer;
      },
      clearTimer: (t) => {
        (t as { live: boolean }).live = false;
      },
      random: () => 0.5,
      firstDelayMs: 1000,
      longestDelayMs: 8000,
    });
    const settle = async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    };
    return {
      scheduler,
      timers,
      settle,
      passes: () => passes,
      most: () => most,
      setForeground(value: boolean) {
        active = value;
        listener(value);
      },
      fire: async () => {
        const next = must(timers.filter((t) => t.live).at(-1));
        next.live = false;
        next.action();
        await settle();
      },
    };
  }

  it('doubles the delay while there is no answer, up to the longest, and starts over after success', async () => {
    const h = harness([
      report('unreachable'),
      report('unreachable'),
      report('unreachable'),
      report('unreachable'),
      report('unreachable'),
      report('empty'),
    ]);
    h.scheduler.nudge();
    await h.settle();
    for (let i = 0; i < 4; i += 1) await h.fire();
    expect(h.timers.map((t) => t.ms)).toEqual([1000, 2000, 4000, 8000, 8000]);
    await h.fire();
    expect(h.passes()).toBe(6);
    expect(h.timers.filter((t) => t.live)).toHaveLength(0);
  });

  it('waits the time the server named after a refusal of the whole batch', async () => {
    const h = harness([report('refused', 30), report('empty')]);
    h.scheduler.nudge();
    await h.settle();
    expect(must(h.timers.at(-1)).ms).toBe(30_000);
  });

  it('runs nothing in the background, cancels the waiting, and sends at once on return', async () => {
    const h = harness([report('unreachable'), report('empty')]);
    h.scheduler.nudge();
    await h.settle();
    expect(h.timers.filter((t) => t.live)).toHaveLength(1);
    h.setForeground(false);
    expect(h.timers.filter((t) => t.live)).toHaveLength(0);
    h.scheduler.nudge();
    await h.settle();
    expect(h.passes()).toBe(1);
    h.setForeground(true);
    await h.settle();
    expect(h.passes()).toBe(2);
  });

  it('never runs two passes at once, and goes again after one when nudged meanwhile', async () => {
    const h = harness([report('empty')]);
    h.scheduler.nudge();
    h.scheduler.nudge();
    h.scheduler.nudge();
    await h.settle();
    expect(h.most()).toBe(1);
    expect(h.passes()).toBe(2);
  });

  it('computes the delay with the spread', () => {
    expect(backoffDelay(0, 1000, 8000, () => 0)).toBe(750);
    expect(backoffDelay(2, 1000, 8000, () => 1)).toBe(5000);
    expect(backoffDelay(30, 1000, 8000, () => 0.5)).toBe(8000);
  });
});

describe('what follows an acknowledgement', () => {
  const report = (removed: number): JournalSendReport => ({
    outcome: 'empty',
    batches: removed === 0 ? 0 : 1,
    removed,
    remaining: 0,
    held: [],
    refusal: null,
  });

  it('runs once a pass removed entries the server acknowledged, and not after a pass that removed none', async () => {
    const runs: number[] = [];
    let removed = 0;
    const pass = thenWhenAcknowledged(
      () => Promise.resolve(report(removed)),
      () => {
        runs.push(removed);
        return Promise.resolve();
      },
    );
    expect(await pass()).toEqual(report(0));
    removed = 2;
    expect(await pass()).toEqual(report(2));
    expect(runs).toEqual([2]);
  });

  it('leaves the report of the pass as it was when it fails', async () => {
    const pass = thenWhenAcknowledged(
      () => Promise.resolve(report(1)),
      () => Promise.reject(new Error('no network')),
    );
    expect(await pass()).toEqual(report(1));
  });
});

import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { FaultyObjectStore } from '../../../../ports/object-store/testing/faulty-object-store.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { OPEN_DATABASE_LICENCE, type RequestTally, type SourceArea } from './source-connector.ts';
import type { MapRecord } from './source-records.ts';
import { changesOf, RecordsDocumentError, SourceRuns } from './source-runs.ts';
import { ConnectorDouble } from './testing/connector-double.ts';
import { InMemorySourceLedger } from './testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from './testing/in-memory-source-snapshots.ts';

const SOURCE = 'invented-map';
const area: SourceArea = {
  areaId: 'an-area',
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [2, 1],
          [2.01, 1],
          [2.01, 1.01],
          [2, 1.01],
          [2, 1],
        ],
      ],
    ],
  },
};

function recordOf(id: number, name: string, day = '2030-01-01'): MapRecord {
  return {
    type: 'map-object',
    sourceId: SOURCE,
    recordId: `node/${String(id)}`,
    licence: OPEN_DATABASE_LICENCE,
    retrieval: {
      address: 'https://extracts.example.test/area.osm.pbf',
      snapshotId: null,
      upstreamDate: day,
      revision: null,
      retrievedOn: day,
    },
    kindId: 'sight',
    rule: 'artwork',
    names: [{ locale: 'en', name, origin: 'source', local: true }],
    location: { latitude: 1.005, longitude: 2.005 },
    boundary: null,
    entrances: [],
    tags: { tourism: 'artwork', name },
    wikidataItem: null,
    signals: { lifecycle: null, hoursClosed: false },
  };
}

describe('a run of a Source on the connector framework (ADR-0030, points 5, 10; NFR-11)', () => {
  let objects: FaultyObjectStore;
  let snapshots: InMemorySourceSnapshots;
  let ledger: InMemorySourceLedger;
  let requests: RequestTally;
  let runs: SourceRuns;
  let removals: { sourceId: string; keepRuns: number }[];
  let clock: number;

  beforeEach(async () => {
    objects = new FaultyObjectStore(new InMemoryObjectStore());
    snapshots = new InMemorySourceSnapshots(
      await mkdtemp(join(tmpdir(), 'promenade-runs-')),
      objects,
    );
    ledger = new InMemorySourceLedger();
    requests = { sent: 0, throttled: 0, failed: 0 };
    removals = [];
    clock = Date.parse('2030-01-07T08:00:00Z');
    runs = new SourceRuns({
      snapshots,
      ledger,
      tally: () => requests,
      retention: {
        removeOld: (sourceId, keepRuns) => {
          removals.push({ sourceId, keepRuns });
          return Promise.resolve([]);
        },
      },
      now: () => new Date((clock += 1000)),
      settings: { timeoutMs: 200, keepRuns: 2 },
    });
  });

  it('keeps the records as one snapshot and writes one line of the ledger', async () => {
    const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [
      recordOf(2, 'Bridge'),
      recordOf(1, 'Arch'),
    ]);
    const outcome = await runs.run(double, area);

    expect(outcome.state).toBe('succeeded');
    if (outcome.state !== 'succeeded') return;
    expect(outcome.records.map((one) => one.recordId)).toEqual(['node/1', 'node/2']);
    const lines = await ledger.lines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      sourceId: SOURCE,
      areaId: 'an-area',
      licence: { name: 'ODbL-1.0', class: 'open' },
      state: 'succeeded',
      records: { fetched: 2, added: 2, altered: 0, removed: 0 },
      matched: null,
      unmatched: null,
      snapshotId: outcome.snapshot.snapshotId,
      failure: null,
    });

    // The snapshot holds the records, each with its Source, licence and retrieval reference.
    const document = JSON.parse(
      new TextDecoder().decode(await snapshots.content(outcome.snapshot)),
    ) as { records: MapRecord[]; licence: unknown; areaId: string };
    expect(document.areaId).toBe('an-area');
    expect(document.licence).toEqual(OPEN_DATABASE_LICENCE);
    for (const record of document.records) {
      expect(record.sourceId).toBe(SOURCE);
      expect(record.licence).toEqual(OPEN_DATABASE_LICENCE);
      expect(record.retrieval.address).toMatch(/^https:/);
      expect(record.retrieval.upstreamDate ?? record.retrieval.revision).not.toBeNull();
    }
    expect(removals).toEqual([{ sourceId: SOURCE, keepRuns: 2 }]);
  });

  it('counts what was added, altered and removed by what it says, not by when it was read', async () => {
    const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [
      recordOf(1, 'Arch'),
      recordOf(2, 'Bridge'),
      recordOf(3, 'Column'),
    ]);
    await runs.run(double, area);
    double.serve([
      recordOf(1, 'Arch', '2030-01-08'),
      recordOf(2, 'Bridge of Sighs'),
      recordOf(4, 'Dome'),
    ]);
    const outcome = await runs.run(double, area);
    if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
    expect(outcome.changes).toEqual({
      added: ['node/4'],
      altered: ['node/2'],
      removed: ['node/3'],
    });
    expect(outcome.line.records).toEqual({ fetched: 3, added: 1, altered: 1, removed: 1 });
    // The connector was handed the records in force.
    expect(double.calls[1]?.context.previous?.map((one) => one.recordId)).toEqual([
      'node/1',
      'node/2',
      'node/3',
    ]);
  });

  it('gives the same records the same snapshot', async () => {
    const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]);
    const first = await runs.run(double, area);
    const second = await runs.run(double, area);
    if (first.state !== 'succeeded' || second.state !== 'succeeded') throw new Error('failed');
    expect(second.snapshot.snapshotId).toBe(first.snapshot.snapshotId);
    expect(second.line.records).toEqual({ fetched: 1, added: 0, altered: 0, removed: 0 });
  });

  it('writes the requests the client counted during the run', async () => {
    const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]);
    requests = { sent: 4, throttled: 1, failed: 0 };
    const wrapped = {
      sourceId: double.sourceId,
      licence: double.licence,
      fetch: async (...args: Parameters<typeof double.fetch>) => {
        requests = { sent: 9, throttled: 2, failed: 1 };
        return double.fetch(...args);
      },
    };
    const outcome = await runs.run(wrapped, area);
    expect(outcome.line.requests).toEqual({ sent: 5, throttled: 1, failed: 1 });
  });

  describe('a Source that fails leaves the last snapshot in force', () => {
    let first: Awaited<ReturnType<SourceRuns['run']>>;
    let double: ConnectorDouble<MapRecord>;

    beforeEach(async () => {
      double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]);
      first = await runs.run(double, area);
      double.serve([recordOf(1, 'Arch'), recordOf(2, 'Bridge')]);
    });

    async function expectFirstInForce(): Promise<void> {
      if (first.state !== 'succeeded') throw new Error('The first run failed.');
      const inForce = await runs.inForce<MapRecord>(SOURCE, 'an-area');
      expect(inForce?.snapshot.snapshotId).toBe(first.snapshot.snapshotId);
      expect(inForce?.records.map((one) => one.recordId)).toEqual(['node/1']);
    }

    it('when its double fails', async () => {
      double.behave({ kind: 'fail', reason: 'the Source answered 500' });
      const outcome = await runs.run(double, area);
      expect(outcome).toMatchObject({ state: 'failed', failure: 'the Source answered 500' });
      expect(outcome.line).toMatchObject({
        state: 'failed',
        records: null,
        snapshotId: null,
        failure: 'the Source answered 500',
      });
      if (outcome.state === 'failed' && first.state === 'succeeded') {
        expect(outcome.inForce?.snapshotId).toBe(first.snapshot.snapshotId);
      }
      await expectFirstInForce();
    });

    it('when its double times out', async () => {
      double.behave({ kind: 'time-out' });
      const outcome = await runs.run(double, area, { timeoutMs: 30 });
      expect(outcome.state).toBe('failed');
      expect(outcome.line.failure).toMatch(/took longer than 30 ms/);
      // The connector was told to stop.
      expect(double.calls.at(-1)?.context.signal.aborted).toBe(true);
      await expectFirstInForce();
    });

    it('but not when it is only slow', async () => {
      double.behave({ kind: 'slow', delayMs: 20 });
      const outcome = await runs.run(double, area, { timeoutMs: 1000 });
      expect(outcome.state).toBe('succeeded');
      expect(outcome.line.records?.added).toBe(1);
    });

    it('when the object store fails while the run keeps its records', async () => {
      objects.inject('put', { kind: 'fail' });
      const outcome = await runs.run(double, area);
      expect(outcome.state).toBe('failed');
      expect(outcome.line.failure).toMatch(/object|store|put/i);
      await expectFirstInForce();
      expect(removals).toHaveLength(1);
    });

    it('when the object store times out while the run reads the snapshot in force', async () => {
      objects.inject('get', { kind: 'time-out', afterMs: 5 });
      const outcome = await runs.run(double, area);
      expect(outcome.state).toBe('failed');
      expect(double.calls).toHaveLength(1);
      await expectFirstInForce();
    });

    it('when its connector gives a record of another Source, or one record twice', async () => {
      double.serve([{ ...recordOf(2, 'Bridge'), sourceId: 'another' }]);
      expect((await runs.run(double, area)).line.failure).toMatch(/gave a record of "another"/);
      double.serve([recordOf(2, 'Bridge'), recordOf(2, 'Bridge')]);
      expect((await runs.run(double, area)).line.failure).toMatch(/node\/2 twice/);
      await expectFirstInForce();
    });
  });

  describe('a snapshot in force that cannot be read for good is taken for none', () => {
    it('when it is not a document of records: the run fetches in full and says why', async () => {
      const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]);
      const stray = await snapshots.keep({
        sourceId: SOURCE,
        address: 'derived:a-seed',
        file: { content: new TextEncoder().encode('{"cities":[]}') },
        mediaType: 'application/json',
      });
      await ledger.record({
        sourceId: SOURCE,
        areaId: 'an-area',
        licence: OPEN_DATABASE_LICENCE,
        state: 'succeeded',
        startedAt: new Date(clock),
        finishedAt: new Date(clock),
        records: { fetched: 0, added: 0, altered: 0, removed: 0 },
        matched: null,
        unmatched: null,
        requests: { sent: 0, throttled: 0, failed: 0 },
        snapshotId: stray.snapshotId,
        fullCopies: [],
        failure: null,
        previousUnreadable: null,
      });

      const outcome = await runs.run(double, area);
      expect(outcome.state).toBe('succeeded');
      expect(double.calls[0]?.context.previous).toBeNull();
      expect(outcome.line.records).toEqual({ fetched: 1, added: 1, altered: 0, removed: 0 });
      expect(outcome.line.previousUnreadable).toBe(
        new RecordsDocumentError(stray.snapshotId, 'it holds no records of "invented-map"').message,
      );
      // The next run reads the snapshot this one kept, and notes nothing.
      const next = await runs.run(double, area);
      expect(next.line.previousUnreadable).toBeNull();
      expect(next.line.records).toEqual({ fetched: 1, added: 0, altered: 0, removed: 0 });
    });

    it('when its object is gone from the bucket', async () => {
      const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]);
      const first = await runs.run(double, area);
      if (first.state !== 'succeeded') throw new Error(first.failure);
      await objects.delete({ bucket: 'private', key: first.snapshot.kept?.key ?? '' });

      double.serve([recordOf(1, 'Arch'), recordOf(2, 'Bridge')]);
      const outcome = await runs.run(double, area);
      expect(outcome.state).toBe('succeeded');
      expect(outcome.line.records).toEqual({ fetched: 2, added: 2, altered: 0, removed: 0 });
      expect(outcome.line.previousUnreadable).toMatch(/cannot be brought back from the bucket/);
    });

    it('but not when the store is only down for now: that run fails, and the next reads it again', async () => {
      const double = new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]);
      await runs.run(double, area);
      objects.inject('get', { kind: 'fail' });
      expect((await runs.run(double, area)).state).toBe('failed');
      const again = await runs.run(double, area);
      expect(again.line.previousUnreadable).toBeNull();
      expect(again.line.records?.added).toBe(0);
    });
  });

  it('keeps a run that succeeded when old snapshots cannot be removed', async () => {
    const failing = new SourceRuns({
      snapshots,
      ledger,
      retention: { removeOld: () => Promise.reject(new Error('the bucket refused')) },
    });
    const outcome = await failing.run(
      new ConnectorDouble(SOURCE, OPEN_DATABASE_LICENCE, [recordOf(1, 'Arch')]),
      area,
    );
    expect(outcome.state).toBe('succeeded');
  });

  it('measures change on whole records', () => {
    expect(changesOf([], [])).toEqual({ added: [], altered: [], removed: [] });
    expect(changesOf([recordOf(1, 'Arch')], [recordOf(1, 'Arch', '2031-05-05')])).toEqual({
      added: [],
      altered: [],
      removed: [],
    });
  });
});

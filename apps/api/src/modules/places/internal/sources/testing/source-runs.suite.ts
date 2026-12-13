import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Database, sql, type UnitOfWork } from '../../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../../ports/object-store/index.ts';
import type { SeedApi } from '../../../places.api.ts';
import { seedOfContent } from '../../seed/seed-files.ts';
import { smallSeed } from '../../seed/testing/small-seed.ts';
import { MapConnector, mapSourceOfCity } from '../map/map-connector.ts';
import { SqlSnapshotRetention } from '../snapshot-retention.ts';
import { SnapshotCache } from '../snapshot-cache.ts';
import { defaultSourceClientSettings, SourceClient } from '../source-client.ts';
import { OPEN_DATABASE_LICENCE, type SourceArea } from '../source-connector.ts';
import type { MapRecord } from '../source-records.ts';
import { SourceRuns } from '../source-runs.ts';
import { SourceSnapshotsStore } from '../source-snapshots-store.ts';
import { SqlSourceLedger } from '../sql-source-ledger.ts';
import { ConnectorDouble } from './connector-double.ts';
import { FakeSources, ManualClock, TEST_USER_AGENT } from './fake-sources.ts';
import {
  fixedTownCityFile,
  fixedTownExtract,
  testExtractDatabaseSettings,
} from './fixed-town-extract.ts';

/**
 * The runs of the Sources against a real Postgres with the migrations
 * applied and an object store (S1.3-03): the ledger of runs, the snapshot in
 * force when a Source or the store fails, the map connector asked through the
 * client of every Source, and the retention rule of old snapshots.
 * `apps/api/integration/` runs it on a database of its own.
 */
export interface SourceRunsContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  /** The object store the runs keep their files in, as a double that can be told to fail. */
  readonly objects: ObjectStore & {
    inject(
      operation: 'put' | 'download',
      fault: { readonly kind: 'fail' } | { readonly kind: 'time-out'; readonly afterMs: number },
    ): void;
  };
  readonly seed: Pick<SeedApi, 'ensureSeedLoaded'>;
}

const CITY = 'city-a';
const area: SourceArea = {
  areaId: CITY,
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [2, 1.001],
          [2.012, 1.001],
          [2.012, 1.011],
          [2, 1.011],
          [2, 1.001],
        ],
      ],
    ],
  },
};

function recordOf(sourceId: string, id: number, name: string): MapRecord {
  return {
    type: 'map-object',
    sourceId,
    recordId: `node/${String(id)}`,
    licence: OPEN_DATABASE_LICENCE,
    retrieval: {
      address: `https://${sourceId}.example.test/extract.osm.pbf`,
      snapshotId: null,
      upstreamDate: '2030-01-01',
      revision: null,
      retrievedOn: '2030-01-01',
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

export function describeSourceRuns(context: () => SourceRunsContext): void {
  describe('the runs of the Sources', () => {
    let cacheDir: string;
    let objects: SourceRunsContext['objects'];
    let ledger: SqlSourceLedger;
    let snapshots: SourceSnapshotsStore;
    let runs: SourceRuns;
    /** Each test names its own Source, so that what one keeps is not what another finds. */
    let sourceId: string;

    beforeAll(async () => {
      cacheDir = await mkdtemp(join(tmpdir(), 'promenade-runs-'));
      const { unitOfWork, seed } = context();
      await unitOfWork.run((tx) =>
        seed.ensureSeedLoaded(tx, {
          seed: seedOfContent(smallSeed(), 'small seed'),
          origin: 'small seed',
        }),
      );
    });

    afterAll(async () => {
      await rm(cacheDir, { recursive: true, force: true });
    });

    beforeEach(() => {
      const { database } = context();
      objects = context().objects;
      ledger = new SqlSourceLedger(database);
      snapshots = new SourceSnapshotsStore(
        database,
        objects,
        new SnapshotCache(cacheDir),
        { userAgent: TEST_USER_AGENT },
        () => Promise.reject(new Error('The network was reached.')),
      );
      runs = new SourceRuns({
        snapshots,
        ledger,
        retention: new SqlSnapshotRetention(database, objects),
        settings: { keepRuns: 1 },
      });
      sourceId = `source-${randomBytes(4).toString('hex')}`;
    });

    it('write one line per run, and the line that succeeded last names the snapshot in force', async () => {
      const double = new ConnectorDouble(sourceId, OPEN_DATABASE_LICENCE, [
        recordOf(sourceId, 1, 'Arch'),
      ]);
      const first = await runs.run(double, area);
      if (first.state !== 'succeeded') throw new Error(first.failure);

      double.behave({ kind: 'fail', reason: 'answered 500' });
      const failed = await runs.run(double, area);
      expect(failed.state).toBe('failed');

      const lines = await ledger.lines({ sourceId });
      expect(lines.map((one) => one.state)).toEqual(['failed', 'succeeded']);
      expect(lines[0]).toMatchObject({
        areaId: CITY,
        licence: { name: 'ODbL-1.0', class: 'open' },
        records: null,
        snapshotId: null,
        failure: 'answered 500',
        matched: null,
        unmatched: null,
      });
      expect(lines[1]).toMatchObject({
        records: { fetched: 1, added: 1, altered: 0, removed: 0 },
        snapshotId: first.snapshot.snapshotId,
      });
      const inForce = await runs.inForce<MapRecord>(sourceId, CITY);
      expect(inForce?.snapshot.snapshotId).toBe(first.snapshot.snapshotId);
      expect(inForce?.records.map((one) => one.recordId)).toEqual(['node/1']);
      expect(await ledger.lastSucceeded(sourceId, 'another-area')).toBeNull();
    });

    it('refuse a line that says it succeeded and names no snapshot', async () => {
      const now = new Date();
      await expect(
        ledger.record({
          sourceId,
          areaId: CITY,
          licence: { name: 'ODbL-1.0', class: 'open' },
          state: 'succeeded',
          startedAt: now,
          finishedAt: now,
          records: { fetched: 0, added: 0, altered: 0, removed: 0 },
          matched: null,
          unmatched: null,
          requests: { sent: 0, throttled: 0, failed: 0 },
          snapshotId: null,
          fullCopies: [],
          failure: null,
          previousUnreadable: null,
        }),
      ).rejects.toThrow(/source_run_succeeded_whole/);
    });

    it('leave the snapshot in force when the object store fails during a run', async () => {
      const double = new ConnectorDouble(sourceId, OPEN_DATABASE_LICENCE, [
        recordOf(sourceId, 1, 'Arch'),
      ]);
      const first = await runs.run(double, area);
      if (first.state !== 'succeeded') throw new Error(first.failure);

      double.serve([recordOf(sourceId, 1, 'Arch'), recordOf(sourceId, 2, 'Bridge')]);
      objects.inject('put', { kind: 'fail' });
      const failed = await runs.run(double, area);
      expect(failed.state).toBe('failed');
      expect(failed.line.failure).toMatch(/put/);

      objects.inject('download', { kind: 'time-out', afterMs: 5 });
      await rm(cacheDir, { recursive: true, force: true });
      const unread = await runs.run(double, area);
      expect(unread.state).toBe('failed');

      const [last] = await ledger.lines({ sourceId });
      expect(last?.state).toBe('failed');
      expect((await ledger.lastSucceeded(sourceId, CITY))?.snapshotId).toBe(
        first.snapshot.snapshotId,
      );
      // Once the store answers again, the next run counts from the snapshot in force.
      const again = await runs.run(double, area);
      expect(again.line.records).toEqual({ fetched: 2, added: 1, altered: 0, removed: 0 });
    });

    it('take a snapshot in force whose object is gone from the bucket for none, and say so in the ledger', async () => {
      const double = new ConnectorDouble(sourceId, OPEN_DATABASE_LICENCE, [
        recordOf(sourceId, 1, 'Arch'),
      ]);
      const first = await runs.run(double, area);
      if (first.state !== 'succeeded') throw new Error(first.failure);
      await objects.delete({ bucket: 'private', key: first.snapshot.kept?.key ?? '' });
      await rm(cacheDir, { recursive: true, force: true });

      double.serve([recordOf(sourceId, 1, 'Arch'), recordOf(sourceId, 2, 'Bridge')]);
      const outcome = await runs.run(double, area);
      expect(outcome.state).toBe('succeeded');
      const [line] = await ledger.lines({ sourceId });
      expect(line?.records).toEqual({ fetched: 2, added: 2, altered: 0, removed: 0 });
      expect(line?.previousUnreadable).toMatch(/cannot be brought back from the bucket/);
    });

    it('keep the map within its stated limit and wait on "retry after", through the client of every Source', async () => {
      const city = fixedTownCityFile();
      const extract = fixedTownExtract();
      const md5 = createHash('md5').update(extract).digest('hex');
      const fake = new FakeSources()
        .on(
          (url) => url.href === city.extract.checksumAddress,
          { status: 503, headers: { 'Retry-After': '4' } },
          { body: `${md5}  extract.osm.pbf\n` },
        )
        .on((url) => url.href === city.extract.address, { body: extract });
      const clock = new ManualClock();
      const client = new SourceClient(
        fake.fetch,
        {
          ...defaultSourceClientSettings,
          userAgent: TEST_USER_AGENT,
          limits: { [sourceId]: { requestsPerMinute: 2 } },
        },
        clock,
      );
      const networked = new SourceSnapshotsStore(
        context().database,
        objects,
        new SnapshotCache(cacheDir),
        { userAgent: TEST_USER_AGENT },
        (address, init) => client.send(init.sourceId, address, { headers: init.headers }),
      );
      const counted = new SourceRuns({
        snapshots: networked,
        ledger,
        tally: (one) => client.tally(one),
      });
      const settings = await testExtractDatabaseSettings();
      const connector = new MapConnector({ ...mapSourceOfCity(city), sourceId }, networked, () =>
        Promise.resolve(settings),
      );

      const outcome = await counted.run(connector, area);
      if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
      // Asked to wait four seconds; then two a minute: thirty seconds from one start to the next.
      expect(clock.waits).toEqual([4000, 26_000, 30_000]);
      expect(outcome.line.requests).toEqual({ sent: 3, throttled: 1, failed: 0 });
      expect(fake.requests.every((one) => one.userAgent === TEST_USER_AGENT)).toBe(true);
      expect(outcome.line.records?.fetched).toBeGreaterThan(20);
    }, 60_000);

    it('remove old snapshots, and none that is in force, that a city version names or that a city records', async () => {
      const { database } = context();
      const double = new ConnectorDouble(sourceId, OPEN_DATABASE_LICENCE, [
        recordOf(sourceId, 1, 'Arch'),
      ]);
      const named = await runs.run(double, area);
      if (named.state !== 'succeeded') throw new Error(named.failure);
      // A city version names the first …
      await database.query(sql`
        INSERT INTO places.city_version (city_id, version_id, manifest)
        VALUES (${CITY}, ${`version-${sourceId}`},
          ${JSON.stringify({ inputs: [{ role: 'extract', snapshotId: named.snapshot.snapshotId }], popularity: null })}::jsonb)`);
      double.serve([recordOf(sourceId, 1, 'Arch II')]);
      const recorded = await runs.run(double, area);
      if (recorded.state !== 'succeeded') throw new Error(recorded.failure);
      // … and the city records the second as an input.
      await snapshots.recordCityInput(CITY, `role-${sourceId}`, recorded.snapshot.snapshotId);

      double.serve([recordOf(sourceId, 1, 'Arch III')]);
      const third = await runs.run(double, area);
      double.serve([recordOf(sourceId, 1, 'Arch IV')]);
      const fourth = await runs.run(double, area);
      if (third.state !== 'succeeded' || fourth.state !== 'succeeded') {
        throw new Error('A run failed.');
      }

      const states = await database.query<{ snapshot_id: string; removed: boolean }>(sql`
        SELECT snapshot_id, removed_at IS NOT NULL AS removed FROM places.source_snapshot
        WHERE source_id = ${sourceId} ORDER BY fetched_at, snapshot_id`);
      const removed = new Map(states.rows.map((row) => [row.snapshot_id, row.removed]));
      expect(removed.get(named.snapshot.snapshotId)).toBe(false);
      expect(removed.get(recorded.snapshot.snapshotId)).toBe(false);
      expect(removed.get(third.snapshot.snapshotId)).toBe(true);
      expect(removed.get(fourth.snapshot.snapshotId)).toBe(false);
      expect(
        await objects.head({ bucket: 'private', key: third.snapshot.kept?.key ?? '' }),
      ).toBeNull();
      expect(
        await objects.head({ bucket: 'private', key: fourth.snapshot.kept?.key ?? '' }),
      ).not.toBeNull();

      // The records of the removed snapshot are kept again when a run gives them again.
      double.serve([recordOf(sourceId, 1, 'Arch III')]);
      const back = await runs.run(double, area);
      if (back.state !== 'succeeded') throw new Error(back.failure);
      expect(back.snapshot.snapshotId).toBe(third.snapshot.snapshotId);
      expect((await runs.inForce<MapRecord>(sourceId, CITY))?.records[0]?.names[0]?.name).toBe(
        'Arch III',
      );
    });
  });
}

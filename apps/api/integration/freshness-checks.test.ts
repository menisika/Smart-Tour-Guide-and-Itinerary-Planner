import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  type ChangeSubject,
  type JobLaunchRecord,
  SCHEDULER_HEADER,
  type TickReport,
  tickReportSchema,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApi } from '../src/configure-api.ts';
import { createFreshnessCheckJob } from '../src/jobs/freshness-check.job.ts';
import { applyMigrations } from '../src/migrate.ts';
import {
  FRESHNESS_CHECKS_API,
  type FreshnessChecksApi,
  type Place,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
  PlacesModule,
  SEED_API,
  type SeedApi,
} from '../src/modules/places/index.ts';
import { PlacesBase } from '../src/modules/places/internal/base/places-base.ts';
import {
  townDecisionsFile,
  townGatheringFile,
  townRecordings,
  townSeedDir,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { gatheringFiles } from '../src/modules/places/internal/gathering/gathering-files.ts';
import { readSeed } from '../src/modules/places/internal/seed/seed-files.ts';
import type { OsmJsonElement } from '../src/modules/places/internal/sources/testing/osm-pbf-writer.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { ConfigModule } from '../src/platform/config/config.module.ts';
import { DatabaseModule } from '../src/platform/database/database.module.ts';
import { Database, sql, UnitOfWork } from '../src/platform/database/index.ts';
import { HttpBoundaryModule } from '../src/platform/http/http.module.ts';
import { asLaunched, SCHEDULER_CLOCK, SchedulerModule } from '../src/platform/scheduler/index.ts';
import { HourlyTick } from '../src/platform/scheduler/hourly-tick.ts';
import { IDENTITY_PROVIDER } from '../src/ports/identity-provider/index.ts';
import { InMemoryIdentityProvider } from '../src/ports/identity-provider/testing/in-memory-identity-provider.ts';
import {
  JOB_EXECUTOR,
  JOB_LAUNCHER,
  JOB_LAUNCHER_CLOCK,
  type JobLauncher,
  JobLauncherModule,
  LAUNCH_ID_VARIABLE,
} from '../src/ports/job-launcher/index.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { ObjectStoreModule } from '../src/ports/object-store/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { NO_REFERRERS, townVariant } from './gathered-town.ts';
import { duckdbExtensionDir } from './test-caches.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The hourly tick and the Freshness Checks (S1.3-07; ADR-0024, rule 3;
 * ADR-0031, points 8, 11, 15), against the Postgres and the object store of
 * the compose environment: the fixed town gathered from the doubles of its
 * Sources with its Curator's decisions, as `job fixed-city` gathers it, and
 * the tick fired by hand over HTTP with the scheduler's credential. A job the
 * tick launches runs as the local executor would run it — the job's own code,
 * recording its start and its end under its launch — in the test's process,
 * not awaited by the tick.
 */
const fixtures = join(import.meta.dirname, '../fixtures');
const storage =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;
const SECRET = 'the-secret-of-the-local-scheduler';
const MAP_SOURCE = 'invented-extracts';

const seed = await readSeed(townSeedDir);
/** The regions of the town's country, as its gathering file names them: the town is data. */
const regionIds = (await gatheringFiles.read(townGatheringFile)).file.regions.map(
  (region) => region.regionId,
);
const localOf = (place: Place): string => place.names.find((name) => name.local)?.name ?? '';
const keyOfLocal = new Map(
  seed.places.map((place) => [place.names.find((name) => name.local)?.name ?? '', place.key]),
);

interface Changes {
  readonly replace: readonly OsmJsonElement[];
  readonly remove: readonly { readonly type: string; readonly id: number }[];
}
const changes = JSON.parse(
  readFileSync(join(fixtures, 'sources/freshness/town-changes.json'), 'utf8'),
) as Changes;
const expected = (
  JSON.parse(readFileSync(join(fixtures, 'sources/freshness/expected-records.json'), 'utf8')) as {
    records: {
      place: string;
      subject: string;
      attribute: string;
      to?: unknown;
      state: string;
    }[];
  }
).records;

/** The town's elements with the changes of `town-changes.json`. */
function changed(elements: OsmJsonElement[]): OsmJsonElement[] {
  const same = (a: { type: string; id: number }, b: { type: string; id: number }) =>
    a.type === b.type && a.id === b.id;
  return elements
    .filter((element) => !changes.remove.some((gone) => same(gone, element)))
    .map((element) => changes.replace.find((one) => same(one, element)) ?? element);
}

interface Running {
  readonly scratch: ScratchDatabase;
  readonly app: NestExpressApplication;
  readonly baseUrl: string;
  readonly clock: { now: number };
  readonly executor: RecordingJobExecutor;
  readonly database: Database;
  tick(): Promise<TickReport>;
  close(): Promise<void>;
}

/**
 * The places module behind the boundary of the API, with the tick and the
 * launcher, over a base of its own that holds the town gathered with its
 * Curator's decisions. The Freshness Checks read the town's Sources as the
 * files given — a later extract, or doubles that do not answer.
 */
async function runningTown(
  sources: { readonly gatheringFile: string; readonly recordings: string },
  options: { readonly runJobs?: boolean } = {},
): Promise<Running> {
  const scratch = await createScratchDatabase();
  await applyMigrations(scratch.url, { quiet: true });
  const config: AppConfig = {
    ...testConfig,
    databaseUrl: scratch.url,
    databaseUrlDirect: scratch.url,
    objectStore: {
      endpoint: storage,
      linkEndpoint: storage,
      region: 'auto',
      accessKeyId: 'promenade-local',
      secretAccessKey: 'promenade-local-secret',
      publicBucket: 'promenade-public',
      privateBucket: 'promenade-private',
      publicBaseUrl: `${storage}/promenade-public`,
    },
    cityData: {
      ...testConfig.cityData,
      fixedCitySeedDir: townSeedDir,
      fixedCityGathering: sources.gatheringFile,
      fixedCitySources: sources.recordings,
      fixedCityDecisions: townDecisionsFile,
      sourceCacheDir: join(tmpdir(), 'promenade-sources-test'),
      duckdbExtensionDir,
    },
    scheduler: { secret: SECRET },
  };
  const clock = { now: Date.parse('2030-01-07T10:05:00Z') };
  let app: NestExpressApplication | null = null;
  const job = createFreshnessCheckJob({
    runnerOf: (context) => context.get<FreshnessChecksApi>(FRESHNESS_CHECKS_API, { strict: false }),
    referrersOf: () => NO_REFERRERS,
    now: () => new Date(clock.now),
  });
  // What the local executor starts as a child process, run here, not awaited by the start.
  const executor = new RecordingJobExecutor(async (execution) => {
    if (options.runJobs === false) return;
    if (app === null || execution.target.kind !== 'job') return;
    if (execution.target.name !== job.name) return;
    const context = app;
    const { args } = execution.target;
    await asLaunched(context, () => job.run(context, args), {
      [LAUNCH_ID_VARIABLE]: execution.launchId,
    });
  });

  const module = await Test.createTestingModule({
    imports: [
      ConfigModule,
      DatabaseModule.forRoot('direct'),
      ObjectStoreModule,
      HttpBoundaryModule,
      AuthenticationModule,
      JobLauncherModule,
      SchedulerModule,
      PlacesModule,
    ],
  })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(IDENTITY_PROVIDER)
    .useValue(new InMemoryIdentityProvider())
    .overrideProvider(JOB_EXECUTOR)
    .useValue(executor)
    .overrideProvider(SCHEDULER_CLOCK)
    .useValue(() => clock.now)
    .overrideProvider(JOB_LAUNCHER_CLOCK)
    .useValue(() => clock.now)
    .compile();
  const started = module.createNestApplication<NestExpressApplication>();
  started.useLogger(false);
  configureApi(started, config);
  await started.listen(0, '127.0.0.1');
  app = started;
  const { port } = started.getHttpServer().address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  // The town as `job fixed-city` gathers it: its frame, its Places from its Sources as they were, its Curator.
  await started
    .get(UnitOfWork)
    .run((tx) => started.get<SeedApi>(SEED_API).ensureFrameLoaded(tx, townSeedDir));
  const gathering = started.get<PlacesGatheringApi>(PLACES_GATHERING_API);
  const first = await gathering.gather({
    gatheringFile: townGatheringFile,
    recordings: townRecordings,
    referrers: NO_REFERRERS,
  });
  expect(first.applied).toBe(true);
  await gathering.applyCuratorDecisions(townDecisionsFile);

  return {
    scratch,
    app: started,
    baseUrl,
    clock,
    executor,
    database: started.get(Database),
    tick: async () => {
      const response = await fetch(`${baseUrl}/api/scheduler/tick`, {
        method: 'POST',
        headers: { [SCHEDULER_HEADER]: SECRET },
      });
      expect(response.status).toBe(200);
      return tickReportSchema.parse(await response.json());
    },
    close: async () => {
      await executor.settled();
      await started.close();
      await scratch.drop();
    },
  };
}

/** Only the check given is due: the others have their next run a week on. */
async function onlyDue(running: Running, checkId: string): Promise<void> {
  const later = new Date(running.clock.now + 7 * 86_400_000);
  await running.database.query(sql`
    update places.freshness_check set next_run_at = ${later} where check_id <> ${checkId}
  `);
}

async function placeKeys(running: Running): Promise<ReadonlyMap<string, string>> {
  const places = await running.app.get(PlacesBase).placesOfRegions(regionIds);
  return new Map(places.map((place) => [place.placeId, keyOfLocal.get(localOf(place)) ?? '']));
}

/** How many rows each table of the base holds. */
async function rowsOfBase(database: Database): Promise<Readonly<Record<string, number>>> {
  const found = await database.query<Record<string, number>>(sql`
    select (select count(*)::integer from places.place) as place,
           (select count(*)::integer from places.place_name) as place_name,
           (select count(*)::integer from places.place_access_rules) as place_access_rules,
           (select count(*)::integer from places.change_record) as change_record,
           (select count(*)::integer from places.source_link) as source_link,
           (select count(*)::integer from places.source_link where gone_since is not null) as gone,
           (select count(*)::integer from places.disagreement) as disagreement
  `);
  return found.rows[0] ?? {};
}

async function lastMapRun(
  database: Database,
): Promise<{ run_id: string; snapshot_id: string | null; state: string }> {
  const found = await database.query<{
    run_id: string;
    snapshot_id: string | null;
    state: string;
  }>(sql`
    select run_id::text as run_id, snapshot_id, state
      from places.source_run where source_id = ${MAP_SOURCE}
     order by run_id desc limit 1
  `);
  const [row] = found.rows;
  if (row === undefined) throw new Error('The map was never read.');
  return row;
}

describe('a tick fired by hand launches the map Freshness Check, which reads a later extract (S1.3-07)', () => {
  let running: Running;
  let first: TickReport;
  let second: TickReport;

  beforeAll(async () => {
    const variant = await townVariant({ day: '2026-12-20', change: changed });
    running = await runningTown(variant);
    await onlyDue(running, 'map');
    first = await running.tick();
    await running.executor.settled();
    // Later in the same hour: the hour had its tick.
    running.clock.now += 40 * 60 * 1000;
    second = await running.tick();
  }, 240_000);

  afterAll(async () => {
    await running.close();
  });

  it('launches the due map Freshness Check as a job through the port, and the daily refresh', () => {
    expect(first.outcome).toBe('ticked');
    // The outbox's hourly task runs inside the tick: the places module writes alerts to it (S1.3-08).
    expect(first.dispatched.map((one) => `${one.taskId} ${one.outcome}`).sort()).toEqual([
      'notifications.outbox ran',
      'places.city-refresh launched',
      'places.freshness-check:map launched',
    ]);
    expect(running.executor.started.map((one) => one.target)).toContainEqual({
      kind: 'job',
      name: 'freshness-check',
      args: ['map'],
    });
  });

  it('writes exactly the change records expected, applied or proposed by the routing table', async () => {
    const run = await lastMapRun(running.database);
    expect(run.state).toBe('succeeded');
    const keys = await placeKeys(running);
    const found = await running.database.query<{
      place_id: string;
      subject: ChangeSubject;
      state: string;
    }>(sql`
      select place_id::text as place_id, subject, state
        from places.change_record where run_id = ${run.run_id}::bigint
       order by change_record_id
    `);
    const written = found.rows
      .map((row) => {
        const subject = row.subject;
        const attribute =
          subject.kind === 'attribute'
            ? subject.attribute
            : subject.kind === 'closed' || subject.kind === 'reopened'
              ? 'status'
              : subject.kind;
        const to =
          subject.kind === 'attribute' || subject.kind === 'closed' || subject.kind === 'reopened'
            ? subject.to
            : undefined;
        return {
          place: keys.get(row.place_id) ?? row.place_id,
          subject: subject.kind,
          attribute,
          to,
          state: row.state,
        };
      })
      .sort((a, b) => (a.place + a.attribute < b.place + b.attribute ? -1 : 1));

    expect(
      written.map(({ place, subject, attribute, state }) => ({ place, subject, attribute, state })),
    ).toEqual(
      expected.map(({ place, subject, attribute, state }) => ({
        place,
        subject,
        attribute,
        state,
      })),
    );
    for (const one of expected.filter((record) => record.to !== undefined)) {
      expect(
        written.find((record) => record.place === one.place && record.attribute === one.attribute)
          ?.to,
      ).toEqual(one.to);
    }
  });

  it('records the job’s own end under its launch, and the check’s next run a week on', async () => {
    const launched = first.dispatched.find((one) => one.taskId === 'places.freshness-check:map');
    const launch: JobLaunchRecord | null = await running.app
      .get<JobLauncher>(JOB_LAUNCHER)
      .launchOf(launched?.launchId ?? '');
    expect(launch).toMatchObject({ state: 'succeeded', exitCode: 0 });
    const check = (await running.app.get<FreshnessChecksApi>(FRESHNESS_CHECKS_API).checks()).find(
      (one) => one.checkId === 'map',
    );
    expect(check).toMatchObject({ lastOutcome: 'succeeded', lastLaunchId: launched?.launchId });
    expect(check?.nextRunAt.toISOString()).toBe('2030-01-14T10:05:00.000Z');
  });

  it('a second tick in the same hour launches nothing', () => {
    expect(second).toEqual({ hour: first.hour, outcome: 'already-ticked', dispatched: [] });
    expect(running.executor.started).toHaveLength(
      first.dispatched.filter((one) => one.outcome === 'launched').length,
    );
  });
});

describe('a Freshness Check whose Source double does not answer (NFR-11)', () => {
  let running: Running;

  beforeAll(async () => {
    running = await runningTown(await townVariant({ day: '2026-12-21', mapFails: true }));
  }, 240_000);

  afterAll(async () => {
    await running.close();
  });

  it('changes nothing in the base, leaves the last snapshot in force, and is due again a day later', async () => {
    const before = await rowsOfBase(running.database);
    const inForce = await lastMapRun(running.database);
    await onlyDue(running, 'map');

    const report = await running.tick();
    const failures = await running.executor.settled();

    expect(report.dispatched.map((one) => one.taskId)).toContain('places.freshness-check:map');
    const failed = failures.find((one): one is Error => one instanceof Error);
    expect(failed?.message).toMatch(/did not answer/);
    expect(await rowsOfBase(running.database)).toEqual(before);
    const after = await lastMapRun(running.database);
    expect(after.state).toBe('failed');
    const succeeded = await running.database.query<{ snapshot_id: string }>(sql`
      select snapshot_id from places.source_run
       where source_id = ${MAP_SOURCE} and state = 'succeeded'
       order by run_id desc limit 1
    `);
    expect(succeeded.rows[0]?.snapshot_id).toBe(inForce.snapshot_id);
    const check = (await running.app.get<FreshnessChecksApi>(FRESHNESS_CHECKS_API).checks()).find(
      (one) => one.checkId === 'map',
    );
    expect(check?.lastOutcome).toBe('failed');
    expect(check?.nextRunAt.toISOString()).toBe('2030-01-08T10:05:00.000Z');
    const launched = report.dispatched.find((one) => one.taskId === 'places.freshness-check:map');
    expect(
      await running.app.get<JobLauncher>(JOB_LAUNCHER).launchOf(launched?.launchId ?? ''),
    ).toMatchObject({ state: 'failed', exitCode: 1 });
  });
});

describe('the table of Freshness Checks over weeks of ticks, with a fake clock', () => {
  let running: Running;

  beforeAll(async () => {
    running = await runningTown(
      { gatheringFile: townGatheringFile, recordings: townRecordings },
      { runJobs: false },
    );
  }, 240_000);

  afterAll(async () => {
    await running.close();
  });

  it('dispatches each check at its interval and never twice in one, and nothing between ticks', async () => {
    const tick = running.app.get(HourlyTick);
    const launches: string[] = [];
    // A tick every hour for five weeks; the jobs are only recorded here, not run.
    const start = Date.parse('2030-02-04T00:30:00Z');
    const executor = running.executor;
    const ranBefore = executor.started.length;
    for (let hour = 0; hour < 35 * 24; hour += 1) {
      running.clock.now = start + hour * 3_600_000;
      const report = await tick.tick(new Date(running.clock.now));
      for (const one of report.dispatched) {
        if (one.taskId.startsWith('places.freshness-check:')) {
          launches.push(
            `${one.taskId.slice('places.freshness-check:'.length)} ${new Date(running.clock.now).toISOString().slice(0, 10)}`,
          );
        }
      }
    }
    // An hour with no tick: the clock moves and nothing runs.
    running.clock.now += 9 * 86_400_000;
    expect(executor.started.length - ranBefore).toBe(
      launches.length + 35 /* one daily refresh a day */,
    );

    expect(launches).toEqual([
      'map 2030-02-04',
      'popularity 2030-02-04',
      'wikidata 2030-02-04',
      'map 2030-02-11',
      'wikidata 2030-02-11',
      'map 2030-02-18',
      'wikidata 2030-02-18',
      'map 2030-02-25',
      'wikidata 2030-02-25',
      'map 2030-03-04',
      'wikidata 2030-03-04',
      'popularity 2030-03-06',
    ]);
  }, 120_000);
});

/** The change records a run of a Source wrote, by the seed key of their Place. */
async function recordsOfRun(running: Running, runId: string) {
  const keys = await placeKeys(running);
  const found = await running.database.query<{
    place_id: string;
    subject: ChangeSubject;
    state: string;
  }>(sql`
    select place_id::text as place_id, subject, state
      from places.change_record where run_id = ${runId}::bigint
     order by change_record_id
  `);
  return found.rows.map((row) => ({
    placeId: row.place_id,
    place: keys.get(row.place_id) ?? '',
    subject: row.subject,
    state: row.state,
  }));
}

describe('the map Freshness Check: a Place that moved, and a check date on the map (S1.3-07)', () => {
  let running: Running;
  const node = (elements: OsmJsonElement[], key: string) => {
    const local = seed.places
      .find((one) => one.key === key)
      ?.names.find((name) => name.local)?.name;
    return elements.find((element) => element.type === 'node' && element.tags?.['name'] === local);
  };

  beforeAll(async () => {
    const variant = await townVariant({
      day: '2026-12-22',
      change: (elements) =>
        elements.map((element) => {
          // The viewpoint is drawn half a kilometre to the north: it moved.
          if (element === node(elements, 'viewpoint') && element.type === 'node') {
            return { ...element, lat: element.lat + 0.0045 };
          }
          // Someone stood at the clock tower and wrote down the day.
          if (element === node(elements, 'clock-tower')) {
            return { ...element, tags: { ...element.tags, check_date: '2029-12-20' } };
          }
          return element;
        }),
    });
    running = await runningTown(variant);
    await onlyDue(running, 'map');
    await running.tick();
    await running.executor.settled();
  }, 240_000);

  afterAll(async () => {
    await running.close();
  });

  it('closes a Place whose record moved beyond the set distance, and makes a new one of the record', async () => {
    const run = await lastMapRun(running.database);
    const written = await recordsOfRun(running, run.run_id);
    const viewpoints = written.filter((record) => record.place === 'viewpoint');
    // Where no Curator looks and nothing refers to it: applied, marked as not reviewed.
    expect(viewpoints.map((record) => [record.subject.kind, record.state])).toEqual([
      ['created', 'applied'],
      ['closed', 'applied'],
    ]);
    const [made, closed] = viewpoints;
    expect(made?.placeId).not.toBe(closed?.placeId);
    expect(closed?.subject).toEqual({ kind: 'closed', from: 'open', to: 'permanently-closed' });
    const links = await running.database.query<{ place_id: string }>(sql`
      select place_id::text as place_id from places.source_link
       where source_id = ${MAP_SOURCE} and record_id = ${`node/${String(
         (await readSeedNode('viewpoint')) ?? 0,
       )}`}
    `);
    expect(links.rows.map((row) => row.place_id)).toEqual([made?.placeId]);
  });

  it('confirms what the map says of a Place a person checked, and writes nothing of the Places it found unchanged', async () => {
    const run = await lastMapRun(running.database);
    const written = await recordsOfRun(running, run.run_id);
    const tower = written.filter((record) => record.place === 'clock-tower');
    expect(tower.map((record) => [record.subject.kind, record.state])).toEqual([
      ['attribute', 'applied'],
      ['confirmed', 'applied'],
    ]);
    expect(tower[1]?.subject).toEqual({ kind: 'confirmed', attribute: 'status', value: 'open' });
    expect(new Set(written.map((record) => record.place))).toEqual(
      new Set(['viewpoint', 'clock-tower']),
    );
  });
});

/** The identifier of the node of the town's map that draws a Place of the seed. */
async function readSeedNode(key: string): Promise<number | undefined> {
  const local = seed.places.find((one) => one.key === key)?.names.find((name) => name.local)?.name;
  const town = JSON.parse(
    readFileSync(join(fixtures, 'small-fixed-city/sources/town.osm.json'), 'utf8'),
  ) as { elements: OsmJsonElement[] };
  return Promise.resolve(
    town.elements.find((element) => element.type === 'node' && element.tags?.['name'] === local)
      ?.id,
  );
}

describe('the Wikidata Freshness Check: what says an item is closed (S1.3-07)', () => {
  let running: Running;
  let keys: ReadonlyMap<string, string>;

  beforeAll(async () => {
    const hostel = seed.places.find((one) => one.key === 'hostel');
    const local = hostel?.names.find((name) => name.local)?.name ?? '';
    const variant = await townVariant({
      day: '2026-12-23',
      items: [
        {
          id: 'Q900000019',
          revision: 3019,
          latitude: hostel?.location.latitude ?? 0,
          longitude: hostel?.location.longitude ?? 0,
          labels: { ru: local },
          // A class no kind is known for: near enough and named alike, it is matched.
          classes: ['Q900000299'],
          dissolved: '+2029-05-01T00:00:00Z',
        },
      ],
    });
    running = await runningTown(variant);
    await onlyDue(running, 'wikidata');
    await running.tick();
    await running.executor.settled();
    keys = await placeKeys(running);
  }, 240_000);

  afterAll(async () => {
    await running.close();
  });

  it('proposes the closing of a protected Place to the Curator, once its day is past', async () => {
    const found = await running.database.query<{
      place_id: string;
      subject: ChangeSubject;
      state: string;
    }>(sql`
      select place_id::text as place_id, subject, state from places.change_record
       where origin_key = 'source:wikidata' and subject_kind = 'closed'
    `);
    const byKey = found.rows.map((row) => [keys.get(row.place_id), row.subject.kind, row.state]);
    // The planetarium closes officially on a day the clock of the check has passed; a Curator decided on it.
    expect(byKey).toContainEqual(['planetarium', 'closed', 'proposed']);
    expect(byKey.every(([, , state]) => state === 'proposed')).toBe(true);
  });

  it('keeps the value where no Curator looks, and counts the disagreement for the freshness of the area', async () => {
    const counted = await running.database.query<{
      place_id: string;
      attribute: string;
      origin_key: string;
      offered: unknown;
    }>(sql`
      select place_id::text as place_id, attribute, origin_key, offered from places.disagreement
    `);
    expect(
      counted.rows.map((row) => [
        keys.get(row.place_id),
        row.attribute,
        row.origin_key,
        row.offered,
      ]),
    ).toContainEqual(['hostel', 'status', 'source:wikidata', 'permanently-closed']);
    const hostel = [...keys].find(([, key]) => key === 'hostel')?.[0] ?? '';
    expect((await running.app.get(PlacesBase).findPlace(hostel))?.status).toBe('open');
  });
});

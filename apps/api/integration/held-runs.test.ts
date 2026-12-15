import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  type ChangeSubject,
  consoleDiscardHeldRunEndpoint,
  consoleHeldRunAnswerSchema,
  consoleHeldRunEndpoint,
  consoleHeldRunSchema,
  consoleReleaseHeldRunEndpoint,
  type Endpoint,
  SCHEDULER_HEADER,
  type TickReport,
  tickReportSchema,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.ts';
import { configureApi } from '../src/configure-api.ts';
import { createFreshnessCheckJob } from '../src/jobs/freshness-check.job.ts';
import { createHeldRunReleaseJob } from '../src/jobs/held-run-release.job.ts';
import {
  AUDIT_LOG,
  type AuditLog,
  ROLES_API,
  type RolesApi,
} from '../src/modules/identity/index.ts';
import {
  HELD_RUN_RELEASER,
  type HeldRunReleaser,
  FRESHNESS_CHECKS_API,
  type FreshnessChecksApi,
  type Place,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
} from '../src/modules/places/index.ts';
import type { OsmJsonElement } from '../src/modules/places/internal/sources/testing/osm-pbf-writer.ts';
import { readSeed } from '../src/modules/places/internal/seed/seed-files.ts';
import { townSeedDir } from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { Database, sql, UnitOfWork } from '../src/platform/database/index.ts';
import { asLaunched, SCHEDULER_CLOCK } from '../src/platform/scheduler/index.ts';
import { IDENTITY_PROVIDER } from '../src/ports/identity-provider/index.ts';
import {
  InMemoryIdentityProvider,
  type SignedIn,
} from '../src/ports/identity-provider/testing/in-memory-identity-provider.ts';
import {
  JOB_EXECUTOR,
  JOB_LAUNCHER_CLOCK,
  LAUNCH_ID_VARIABLE,
} from '../src/ports/job-launcher/index.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { NO_REFERRERS, rowsOfBase, townBase, type TownBase, townVariant } from './gathered-town.ts';

/**
 * A run that would change too much is held (S1.3-08; ADR-0031, point 12;
 * ADR-0020, point 1): the fixed town gathered with its Curator's decisions,
 * the whole API over it, and a later extract of the town in which every
 * Place's hours say "off" — the table of signals reads that as closed for a
 * time — read by the map Freshness Check the hourly tick launches, fired by
 * hand. Its alert goes through the outbox to the mail catcher of the compose
 * environment, to an address of this file's own; a Curator releases it in
 * the console and its job applies it; a second held run is discarded.
 *
 * The change records the release writes are written down in
 * `fixtures/sources/freshness/held-run-expected.json`, by the key of each
 * Place in the seed; `UPDATE_HELD_RUN_EXPECTED=1` writes it again from what
 * the release applied, to be read before it is committed.
 */
const SECRET = 'the-secret-of-the-local-scheduler';
const fixtures = join(import.meta.dirname, '../fixtures');
const expectedFile = join(fixtures, 'sources/freshness/held-run-expected.json');
const smtpUrl = `smtp://127.0.0.1:${process.env['PROMENADE_MAIL_SMTP_PORT'] ?? '1025'}`;
const mailApi = `http://127.0.0.1:${process.env['PROMENADE_MAIL_UI_PORT'] ?? '8025'}/api/v1`;
const address = `administrators-${randomUUID().slice(0, 8)}@promenade.test`;

const seed = await readSeed(townSeedDir);
const keyOfLocal = new Map(
  seed.places.map((place) => [place.names.find((name) => name.local)?.name ?? '', place.key]),
);
const localOf = (place: Place): string => place.names.find((name) => name.local)?.name ?? '';

/** Every Place of the town says its hours are "off": a mass edit of the map. */
function everyPlaceOff(elements: OsmJsonElement[]): OsmJsonElement[] {
  return elements.map((element) =>
    element.tags?.['name'] === undefined || element.tags['highway'] !== undefined
      ? element
      : { ...element, tags: { ...element.tags, opening_hours: 'off' } },
  );
}

/** Every Place of the town keeps new hours: another mass edit. */
function everyPlaceNewHours(elements: OsmJsonElement[]): OsmJsonElement[] {
  return elements.map((element) =>
    element.tags?.['name'] === undefined || element.tags['highway'] !== undefined
      ? element
      : { ...element, tags: { ...element.tags, opening_hours: 'Mo-Su 09:00-21:00' } },
  );
}

interface CaughtMessage {
  readonly Subject: string;
}

/** The messages the catcher holds for this file's address about a held run, waiting a little for a late one. */
async function caught(heldRunId: string, atLeast: number): Promise<readonly CaughtMessage[]> {
  const read = async () => {
    const query = encodeURIComponent(`to:${address}`);
    const response = await fetch(`${mailApi}/search?query=${query}&limit=200`);
    expect(response.status).toBe(200);
    const found = (await response.json()) as { messages: CaughtMessage[] };
    return found.messages.filter((message) => message.Subject.startsWith(`Run ${heldRunId} `));
  };
  for (let tries = 0; tries < 30; tries += 1) {
    const found = await read();
    if (found.length >= atLeast) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return read();
}

interface Written {
  readonly place: string;
  readonly subject: string;
  readonly attribute: string;
  readonly to: unknown;
  readonly state: string;
}

let town: TownBase;
let app: NestExpressApplication;
let baseUrl: string;
let executor: RecordingJobExecutor;
let curator: SignedIn;
let database: Database;
const clock = { now: Date.parse('2030-01-07T10:05:00Z') };

async function ask(
  endpoint: Endpoint,
  params: Readonly<Record<string, string>>,
  body?: unknown,
): Promise<{ readonly status: number; readonly body: unknown }> {
  const path = endpoint.path.replace(/:(\w+)/g, (_match, name: string) =>
    encodeURIComponent(params[name] ?? ''),
  );
  const response = await fetch(`${baseUrl}${path}`, {
    method: endpoint.method,
    headers: {
      [CLIENT_VERSION_HEADER]: 'console/1.0.0',
      'content-type': 'application/json',
      [AUTHORIZATION_HEADER]: `Bearer ${curator.token}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function tick(): Promise<TickReport> {
  const response = await fetch(`${baseUrl}/api/scheduler/tick`, {
    method: 'POST',
    headers: { [SCHEDULER_HEADER]: SECRET },
  });
  expect(response.status).toBe(200);
  return tickReportSchema.parse(await response.json());
}

/** The Places of the town by their key in the seed, as the base holds them. */
async function placesByKey(): Promise<ReadonlyMap<string, Place>> {
  const regionIds = (await town.base.listRegions()).map((region) => region.regionId);
  const places = await town.base.placesOfRegions(regionIds);
  return new Map(places.map((place) => [keyOfLocal.get(localOf(place)) ?? place.placeId, place]));
}

/** The change records a run of the ledger wrote, by the key of their Place, in a stable order. */
async function writtenBy(runId: string): Promise<Written[]> {
  const keys = new Map([...(await placesByKey())].map(([key, place]) => [place.placeId, key]));
  const found = await database.query<{
    place_id: string;
    subject: ChangeSubject;
    state: string;
  }>(sql`
    select place_id::text as place_id, subject, state
      from places.change_record where run_id = ${runId}::bigint
     order by change_record_id
  `);
  return found.rows
    .map((row) => {
      const { subject } = row;
      const attribute =
        subject.kind === 'attribute' || subject.kind === 'confirmed'
          ? subject.attribute
          : subject.kind === 'closed' || subject.kind === 'reopened'
            ? 'status'
            : subject.kind;
      const to =
        subject.kind === 'attribute' || subject.kind === 'closed' || subject.kind === 'reopened'
          ? subject.to
          : null;
      return {
        place: keys.get(row.place_id) ?? row.place_id,
        subject: subject.kind,
        attribute,
        to,
        state: row.state,
      };
    })
    .sort((a, b) =>
      `${a.place} ${a.attribute} ${a.subject}` < `${b.place} ${b.attribute} ${b.subject}` ? -1 : 1,
    );
}

async function heldRunRow(heldRunId: string): Promise<{
  state: string;
  check_id: string | null;
  closures: number;
  over_closures: boolean;
  source_run_ids: string[];
  notification_id: string | null;
}> {
  const found = await database.query<{
    state: string;
    check_id: string | null;
    closures: number;
    over_closures: boolean;
    source_run_ids: string[];
    notification_id: string | null;
  }>(sql`
    select state, check_id, closures, over_closures, source_run_ids::text[] as source_run_ids,
           notification_id
      from places.held_run where held_run_id = ${heldRunId}::bigint
  `);
  const [row] = found.rows;
  if (row === undefined) throw new Error(`No held run ${heldRunId}.`);
  return row;
}

beforeAll(async () => {
  town = await townBase();
  await town.loadFrame();
  await town.gather();
  await town.decide();
  const variant = await townVariant({ day: '2026-12-21', change: everyPlaceOff });
  const config: AppConfig = {
    ...town.config,
    scheduler: { secret: SECRET },
    notifications: {
      smtpUrl,
      from: 'Promenade <notifications@promenade.test>',
      alertEmail: address,
      language: 'en',
    },
    cityData: {
      ...town.config.cityData,
      fixedCityGathering: variant.gatheringFile,
      fixedCitySources: variant.recordings,
    },
  };
  let started: NestExpressApplication | null = null;
  const now = () => new Date(clock.now);
  const jobs = [
    createFreshnessCheckJob({
      runnerOf: (context) =>
        context.get<FreshnessChecksApi>(FRESHNESS_CHECKS_API, { strict: false }),
      referrersOf: () => NO_REFERRERS,
      now,
    }),
    createHeldRunReleaseJob({
      releaserOf: (context) => context.get<HeldRunReleaser>(HELD_RUN_RELEASER, { strict: false }),
      referrersOf: () => NO_REFERRERS,
      now,
    }),
  ];
  // What the local executor starts as a child process, run here, not awaited by the start.
  executor = new RecordingJobExecutor(async (execution) => {
    const context = started;
    const { target } = execution;
    if (context === null || target.kind !== 'job') return;
    const job = jobs.find((one) => one.name === target.name);
    if (job === undefined) return;
    await asLaunched(context, () => job.run(context, target.args), {
      [LAUNCH_ID_VARIABLE]: execution.launchId,
    });
  });
  const identities = new InMemoryIdentityProvider();
  const module = await Test.createTestingModule({ imports: [AppModule, AuthenticationModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(IDENTITY_PROVIDER)
    .useValue(identities)
    .overrideProvider(JOB_EXECUTOR)
    .useValue(executor)
    .overrideProvider(SCHEDULER_CLOCK)
    .useValue(() => clock.now)
    .overrideProvider(JOB_LAUNCHER_CLOCK)
    .useValue(() => clock.now)
    .compile();
  started = module.createNestApplication<NestExpressApplication>();
  started.useLogger(false);
  configureApi(started, config);
  await started.listen(0, '127.0.0.1');
  app = started;
  baseUrl = `http://127.0.0.1:${String((started.getHttpServer().address() as AddressInfo).port)}`;
  database = started.get(Database);
  curator = identities.signInWithAddress('curator@example.test');
  const roles = started.get<RolesApi>(ROLES_API, { strict: false });
  await started
    .get(UnitOfWork)
    .run((tx) => roles.grantRoles(tx, curator.personId, ['curator'], { kind: 'job', job: 'test' }));
  // Only the map is due: the other checks have their next run a week on.
  await database.query(sql`
    update places.freshness_check
       set next_run_at = ${new Date(clock.now + 7 * 86_400_000)}
     where check_id <> 'map'
  `);
}, 300_000);

afterAll(async () => {
  await executor.settled();
  await app.close();
  await town.close();
});

describe('a run of the map that would close too many Places, held by the tick fired by hand (Done when 1)', () => {
  let report: TickReport;
  let heldRunId: string;
  let mapRunId: string;
  let before: Readonly<Record<string, number>>;
  let placesBefore: string;

  beforeAll(async () => {
    before = await rowsOfBase(town);
    placesBefore = JSON.stringify([...(await placesByKey())]);
    report = await tick();
    const outcomes = await executor.settled();
    expect(outcomes.filter((outcome) => outcome !== undefined)).toEqual([]);
    const held = await database.query<{ held_run_id: string }>(sql`
      select held_run_id::text as held_run_id from places.held_run order by held_run_id
    `);
    heldRunId = held.rows[0]?.held_run_id ?? '';
    mapRunId = (await heldRunRow(heldRunId)).source_run_ids[0] ?? '';
  }, 300_000);

  it('launches the map Freshness Check as a job, which reads the later extract and is held', async () => {
    expect(report.dispatched.map((one) => `${one.taskId} ${one.outcome}`)).toContain(
      'places.freshness-check:map launched',
    );
    const row = await heldRunRow(heldRunId);
    expect(row).toMatchObject({ state: 'held', check_id: 'map', over_closures: true });
    expect(row.closures).toBeGreaterThan(20);
    expect(row.source_run_ids).toHaveLength(1);
    const check = (
      await app.get<FreshnessChecksApi>(FRESHNESS_CHECKS_API, { strict: false }).checks()
    ).find((one) => one.checkId === 'map');
    // The check read what it was to read: it succeeded, and its run is held.
    expect(check?.lastOutcome).toBe('succeeded');
  });

  it('applies nothing: no change record of the run, no Place changed, nothing else written', async () => {
    expect(await writtenBy(mapRunId)).toEqual([]);
    expect(await rowsOfBase(town)).toEqual(before);
    expect(JSON.stringify([...(await placesByKey())])).toBe(placesBefore);
  });

  it('sends exactly one alert through the outbox to the mail catcher, naming the run and the console', async () => {
    const messages = await caught(heldRunId, 1);
    expect(messages).toHaveLength(1);
    const delivered = await database.query<{ delivered_at: Date | null; attempts: number }>(sql`
      select delivered_at, attempts from notifications.outbox
       where notification_id = ${(await heldRunRow(heldRunId)).notification_id}::bigint
    `);
    expect(delivered.rows[0]?.delivered_at).not.toBeNull();
  });

  it('shows the run to a Curator with what it would have done and its limits', async () => {
    const answer = await ask(consoleHeldRunEndpoint, { heldRunId });
    expect(answer.status).toBe(200);
    const { run, history } = consoleHeldRunSchema.parse(answer.body);
    expect(run).toMatchObject({
      heldRunId,
      checkId: 'map',
      state: 'held',
      closures: { limit: 20 },
      over: { closures: true },
    });
    expect(run.would.closures).toBe(run.closures.would);
    expect(history[0]).toMatchObject({ runId: mapRunId, outcome: 'held', applied: 0 });
  });

  it('applies exactly its changes when a Curator releases it, with one entry of the audit log', async () => {
    const audit = app.get<AuditLog>(AUDIT_LOG, { strict: false });
    const answer = await ask(consoleReleaseHeldRunEndpoint, { heldRunId }, {});
    expect(answer.status).toBe(202);
    const released = consoleHeldRunAnswerSchema.parse(answer.body);
    expect(released.run.state).toBe('releasing');
    expect(released.launch?.launched).toBe(true);
    const outcomes = await executor.settled();
    expect(outcomes.filter((outcome) => outcome !== undefined)).toEqual([]);

    expect((await heldRunRow(heldRunId)).state).toBe('released');
    const written = await writtenBy(mapRunId);
    if (process.env['UPDATE_HELD_RUN_EXPECTED'] === '1') {
      writeFileSync(
        expectedFile,
        `${JSON.stringify(
          {
            about:
              'The change records the release of a held run writes (S1.3-08; integration/held-runs.test.ts): the fixed town gathered with its Curator\'s decisions, then a later extract of its map in which every Place says its hours are "off". The run is held, released by a Curator, and applies these, by the key of each Place in the seed — what the same run applies with the limits off: a closure for a time and the hours "off", applied where no Curator looks, proposed to the Curator in the old town and for the Places its decisions protect.',
            records: written,
          },
          null,
          2,
        )}\n`,
      );
    }
    const expected = (JSON.parse(readFileSync(expectedFile, 'utf8')) as { records: Written[] })
      .records;
    expect(written).toEqual(expected);
    expect(written.length).toBeGreaterThan(0);

    const entries = await audit.entriesAbout('held-run', heldRunId);
    expect(entries.map((entry) => entry.action)).toEqual(['run.release']);
    expect(entries[0]?.actor).toEqual({ kind: 'person', personId: curator.personId });
  });

  it('refuses to release it twice, and writes no entry for the refusal', async () => {
    const audit = app.get<AuditLog>(AUDIT_LOG, { strict: false });
    const answer = await ask(consoleReleaseHeldRunEndpoint, { heldRunId }, {});
    expect(answer.status).toBe(409);
    expect(answer.body).toMatchObject({ error: { code: 'console.held-run-decided' } });
    expect(await audit.entriesAbout('held-run', heldRunId)).toHaveLength(1);
  });
});

describe('a second held run, discarded (Done when 1)', () => {
  let heldRunId: string;
  let mapRunId: string;
  let before: Readonly<Record<string, number>>;

  beforeAll(async () => {
    const variant = await townVariant({ day: '2026-12-28', change: everyPlaceNewHours });
    before = await rowsOfBase(town);
    const report = await app
      .get<PlacesGatheringApi>(PLACES_GATHERING_API, { strict: false })
      .gather({
        gatheringFile: variant.gatheringFile,
        recordings: variant.recordings,
        referrers: NO_REFERRERS,
        read: 'map',
      });
    heldRunId = report.heldRun?.heldRunId ?? '';
    mapRunId = (await heldRunRow(heldRunId)).source_run_ids[0] ?? '';
  }, 300_000);

  it('is held, and alerts once', async () => {
    expect((await heldRunRow(heldRunId)).state).toBe('held');
    expect(await caught(heldRunId, 1)).toHaveLength(1);
  });

  it('applies nothing when a Curator discards it, with one entry of the audit log', async () => {
    const audit = app.get<AuditLog>(AUDIT_LOG, { strict: false });
    const answer = await ask(consoleDiscardHeldRunEndpoint, { heldRunId }, {});
    expect(answer.status).toBe(200);
    expect(consoleHeldRunAnswerSchema.parse(answer.body)).toMatchObject({
      run: { state: 'discarded' },
      launch: null,
    });
    await executor.settled();
    expect(await writtenBy(mapRunId)).toEqual([]);
    expect(await rowsOfBase(town)).toEqual(before);
    expect((await audit.entriesAbout('held-run', heldRunId)).map((entry) => entry.action)).toEqual([
      'run.discard',
    ]);
    // A discarded run is not released afterwards.
    const again = await ask(consoleReleaseHeldRunEndpoint, { heldRunId }, {});
    expect(again.body).toMatchObject({ error: { code: 'console.held-run-decided' } });
  });
});

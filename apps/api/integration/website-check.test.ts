import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AUTHORIZATION_HEADER,
  type ChangeRecord,
  CLIENT_VERSION_HEADER,
  consoleCheckStartAnswerSchema,
  consoleConfirmAnswerSchema,
  consoleConfirmPlaceEndpoint,
  consoleDismissReadingEndpoint,
  consoleEnterHoursEndpoint,
  consoleReadingAnswerSchema,
  consoleStartCheckEndpoint,
  type ConsoleWebsites,
  consoleWebsitesEndpoint,
  consoleWebsitesSchema,
  type Endpoint,
} from '@promenade/contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.ts';
import { configureApi } from '../src/configure-api.ts';
import { ROLES_API, type RolesApi } from '../src/modules/identity/index.ts';
import {
  KEY_PLACES_API,
  type KeyPlacesApi,
  POPULARITY_API,
  type PopularityApi,
} from '../src/modules/places/index.ts';
import { townSeedDir } from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import type { OsmJsonElement } from '../src/modules/places/internal/sources/testing/osm-pbf-writer.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { UnitOfWork } from '../src/platform/database/index.ts';
import {
  migrateWorkflowTables,
  runWorkflows,
  WorkflowRegistry,
} from '../src/platform/workflows/index.ts';
import { IDENTITY_PROVIDER } from '../src/ports/identity-provider/index.ts';
import {
  InMemoryIdentityProvider,
  type SignedIn,
} from '../src/ports/identity-provider/testing/in-memory-identity-provider.ts';
import { JOB_EXECUTOR } from '../src/ports/job-launcher/index.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { townBase, type TownBase, townVariant } from './gathered-town.ts';

/**
 * The website Freshness Check and the Places to check in person (S1.3-08;
 * ADR-0031, points 3, 8, 17, 18, 19; ADR-0012), against the Postgres and the
 * object store of the compose environment: the fixed town gathered from its
 * Sources, then from a later extract that writes a website on nine Places of
 * its old town — the area opened to a Curator —, served by the pages recorded
 * in `fixtures/websites`. A Curator starts the check by hand through the
 * console's API; the API enqueues its durable workflow and launches the
 * worker, whose drain runs here, in the test's process, on the worker's own
 * code; then the Curator answers what it found.
 */
const recordings = join(import.meta.dirname, '../fixtures/websites/recordings.json');
const MAP_SOURCE = 'invented-extracts';
const CLIENT = { [CLIENT_VERSION_HEADER]: 'console/1.0.0' };
/** What every recorded page carries beside what the check may keep. */
const SENTINELS = ['Секретовна', '345-67-89', 'private.person', 'Бронирование', 'Шиномонтаж'];

/** The websites the later extract writes, by the record of the map of each Place. */
const WEBSITES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  // Markup equal to its hours: a confirmation.
  'node/8036': { website: 'https://korica.example.test/' },
  // Markup with other hours, behind a redirect of its own host: a Proposed Change.
  'node/8037': { website: 'http://u-mosta.example.test/' },
  // Hours in text only, in Russian, `be` and English: fragments for the Curator.
  'node/8038': { website: 'https://samovar.example.test/' },
  'node/8030': { 'contact:website': 'vezha.example.test' },
  'node/8039': { website: 'https://hotel.example.test/en/' },
  // A host whose name no longer resolves: the list to check in person.
  'node/8042': { website: 'https://zarya-kino.example.test/' },
  // A robots file that refuses every client: nothing.
  'node/8043': { website: 'https://most.example.test/' },
  // A page about something else: the address proposed for removal.
  'node/8035': { website: 'https://bani.example.test/' },
  // A social network is no Place's own website: not read.
  'node/8029': { website: 'https://www.instagram.com/townhall.example' },
};

/** The town's elements with the websites above. */
function withWebsites(elements: OsmJsonElement[]): OsmJsonElement[] {
  return elements.map((element) => {
    const added = WEBSITES[`${element.type}/${String(element.id)}`];
    return added === undefined ? element : { ...element, tags: { ...element.tags, ...added } };
  });
}

let town: TownBase;
let app: NestExpressApplication;
let baseUrl: string;
let curator: SignedIn;
let observer: Pool;
let executor: RecordingJobExecutor;
let cityId: string;

async function ask(
  endpoint: Endpoint,
  input: {
    readonly params?: Readonly<Record<string, string>>;
    readonly body?: unknown;
  } = {},
): Promise<{ readonly status: number; readonly body: unknown }> {
  const path = endpoint.path.replace(/:(\w+)/g, (_match, name: string) =>
    encodeURIComponent(input.params?.[name] ?? ''),
  );
  const response = await fetch(`${baseUrl}${path}`, {
    method: endpoint.method,
    headers: {
      ...CLIENT,
      'content-type': 'application/json',
      [AUTHORIZATION_HEADER]: `Bearer ${curator.token}`,
    },
    ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
  });
  return { status: response.status, body: await response.json() };
}

/** The Place a record of the map is linked to. */
async function placeOf(recordId: string): Promise<string> {
  const found = await observer.query<{ place_id: string }>(
    'select place_id::text as place_id from places.source_link where source_id = $1 and record_id = $2',
    [MAP_SOURCE, recordId],
  );
  const placeId = found.rows[0]?.place_id;
  if (placeId === undefined) throw new Error(`No Place holds ${recordId}.`);
  return placeId;
}

async function recordsOfCheck(placeId: string): Promise<ChangeRecord[]> {
  const history = await town.changes.history(placeId);
  return (history?.records ?? []).filter(
    (record) => record.origin.kind === 'freshness-check' && record.origin.checkId === 'website',
  );
}

async function auditOf(action: string): Promise<{ entity_type: string; entity_id: string }[]> {
  const found = await observer.query<{ entity_type: string; entity_id: string }>(
    'select entity_type, entity_id from identity.audit_entry where action = $1 order by audit_id',
    [action],
  );
  return found.rows;
}

async function websites(): Promise<ConsoleWebsites> {
  const answer = await ask(consoleWebsitesEndpoint, { params: { cityId } });
  expect(answer.status).toBe(200);
  return consoleWebsitesSchema.parse(answer.body);
}

beforeAll(async () => {
  town = await townBase();
  cityId = await town.loadFrame();
  expect((await town.gather()).applied).toBe(true);
  await town.decide();
  await town.app.get<PopularityApi>(POPULARITY_API).replayCity(cityId, townSeedDir);
  await town.app.get<KeyPlacesApi>(KEY_PLACES_API).seedKeyPlaces(cityId);
  // The extract of the next week writes the websites: what the Source supplied, it changes.
  const later = await townVariant({ day: '2030-01-06', change: withWebsites });
  const regathered = await town.gather(later);
  expect(regathered.applied).toBe(true);
  expect(regathered.heldRun ?? null).toBeNull();
  await migrateWorkflowTables(town.scratch.url);

  const config: AppConfig = { ...town.config, websites: { recordings } };
  const identities = new InMemoryIdentityProvider();
  // The worker's launch is recorded; its drain runs below, in this process.
  executor = new RecordingJobExecutor();
  const module = await Test.createTestingModule({ imports: [AppModule, AuthenticationModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(IDENTITY_PROVIDER)
    .useValue(identities)
    .overrideProvider(JOB_EXECUTOR)
    .useValue(executor)
    .compile();
  app = module.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  configureApi(app, config);
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;

  curator = identities.signInWithAddress('curator@example.test');
  const roles = app.get<RolesApi>(ROLES_API, { strict: false });
  await app
    .get(UnitOfWork, { strict: false })
    .run((tx) =>
      roles.grantRoles(tx, curator.personId, ['curator'], { kind: 'job', job: 'website-test' }),
    );
  observer = town.scratch.pool(2);
}, 240_000);

afterAll(async () => {
  await observer.end();
  await executor.settled();
  await app.close();
  await town.close();
});

describe('the website Freshness Check, started by hand in the console (S1.3-08, Done when 3)', () => {
  it('runs as a durable workflow on the recorded pages, its fragments beside the current hours, a vanished host on the list to check in person', async () => {
    const statusOfKino = (await town.base.findPlace(await placeOf('node/8042')))?.status;

    const started = await ask(consoleStartCheckEndpoint, {
      params: { checkId: 'website' },
      body: {},
    });
    expect(started.status).toBe(202);
    expect(consoleCheckStartAnswerSchema.parse(started.body).launch.launched).toBe(true);
    // The API enqueued the workflow and launched the worker — no job in between.
    expect(executor.started.map((one) => one.target)).toEqual([{ kind: 'worker' }]);
    expect(await auditOf('check.start')).toEqual([
      { entity_type: 'freshness-check', entity_id: 'website' },
    ]);

    const drained = await runWorkflows({
      databaseUrl: town.scratch.url,
      definitions: app.get(WorkflowRegistry, { strict: false }).definitions(),
      pollMs: 100,
    });
    expect(drained).toMatchObject({ queues: ['places'], succeeded: 1, failed: 0 });

    // Hours from markup equal to the base: a confirmation.
    const korica = await recordsOfCheck(await placeOf('node/8036'));
    expect(korica.map((record) => [record.subject.kind, record.state])).toEqual([
      ['confirmed', 'applied'],
    ]);
    // Other hours from markup: a Proposed Change for the Curator, with the address, time, hash and fragment.
    const [mosta] = await recordsOfCheck(await placeOf('node/8037'));
    expect(mosta).toMatchObject({
      state: 'proposed',
      subject: {
        kind: 'attribute',
        attribute: 'openingHours',
        to: { openingHours: 'Mo-Su 12:00-23:00' },
      },
      evidence: {
        kind: 'freshness-check',
        // Read after the redirect of its own host.
        address: 'https://u-mosta.example.test/',
        fragment: 'openingHours: Mo-Su 12:00-23:00',
      },
    });
    // A page about something else: no evidence of hours, and the address proposed for removal.
    const [bani] = await recordsOfCheck(await placeOf('node/8035'));
    expect(bani).toMatchObject({ state: 'proposed', subject: { attribute: 'tags' } });
    expect((bani?.subject as { to: Record<string, string> }).to['website']).toBeUndefined();
    // A refusal, a social network: nothing.
    expect(await recordsOfCheck(await placeOf('node/8043'))).toEqual([]);
    expect(await recordsOfCheck(await placeOf('node/8029'))).toEqual([]);

    const found = await websites();
    expect(found.figures).toEqual({
      // Eight read — the social network is not —: six answered, a host gone and a refusal did not.
      read: 8,
      answering: 750,
      notAnswering: 250,
      hoursInMarkup: 250,
      hoursInText: 375,
    });
    const fragments = new Map(found.fragments.map((one) => [one.place.placeId, one]));
    expect(fragments.get(await placeOf('node/8038'))).toMatchObject({
      fragment: 'Режим работы: ежедневно 10:00–22:00, кухня до 21:30.',
      markupHours: null,
      current: { openingHours: null, setBy: null, readable: false },
    });
    expect(fragments.get(await placeOf('node/8030'))?.fragment).toBe(
      'Гадзіны працы: аўт–нд 10:00–19:00, пн — выхадны.',
    );
    expect(fragments.get(await placeOf('node/8039'))).toMatchObject({
      fragment: 'Reception is open daily 08:00–23:00. Late arrivals, please call ahead.',
      current: {
        openingHours: '24/7',
        readable: true,
        setBy: { licence: expect.any(String) as unknown },
      },
    });
    expect(found.fragments).toHaveLength(3);

    // The website that no longer exists: on the list, its status unchanged.
    const kino = await placeOf('node/8042');
    expect(found.inPerson.find((one) => one.place.placeId === kino)).toMatchObject({
      reason: 'website-gone',
      lastConfirmedAt: null,
    });
    expect((await town.base.findPlace(kino))?.status).toBe(statusOfKino);
    expect(await recordsOfCheck(kino)).toEqual([]);
  });

  it('enters the hours a fragment shows, and dismisses another, each with its entry of the audit log', async () => {
    const found = await websites();
    const samovar = await placeOf('node/8038');
    const vezha = await placeOf('node/8030');
    const entering = found.fragments.find((one) => one.place.placeId === samovar);
    const dismissing = found.fragments.find((one) => one.place.placeId === vezha);
    if (entering === undefined || dismissing === undefined) throw new Error('No fragments.');

    const unreadable = await ask(consoleEnterHoursEndpoint, {
      params: { readingId: entering.readingId },
      body: { openingHours: 'когда как' },
    });
    expect(unreadable).toMatchObject({
      status: 422,
      body: { error: { code: 'console.hours-unreadable' } },
    });

    const entered = await ask(consoleEnterHoursEndpoint, {
      params: { readingId: entering.readingId },
      body: { openingHours: 'Mo-Su 10:00-22:00' },
    });
    expect(entered.status).toBe(200);
    expect(consoleReadingAnswerSchema.parse(entered.body)).toMatchObject({
      state: 'entered',
      records: [
        {
          state: 'accepted',
          origin: { kind: 'freshness-check', checkId: 'website' },
          subject: {
            attribute: 'openingHours',
            from: null,
            to: { openingHours: 'Mo-Su 10:00-22:00' },
          },
          evidence: { fragment: 'Режим работы: ежедневно 10:00–22:00, кухня до 21:30.' },
        },
      ],
    });
    expect((await town.base.findPlace(samovar))?.accessRules?.openingHours).toBe(
      'Mo-Su 10:00-22:00',
    );

    const dismissed = await ask(consoleDismissReadingEndpoint, {
      params: { readingId: dismissing.readingId },
      body: {},
    });
    expect(consoleReadingAnswerSchema.parse(dismissed.body)).toMatchObject({
      state: 'dismissed',
      records: [],
    });
    const again = await ask(consoleDismissReadingEndpoint, {
      params: { readingId: dismissing.readingId },
      body: {},
    });
    expect(again).toMatchObject({
      status: 409,
      body: { error: { code: 'console.reading-decided' } },
    });

    expect(await auditOf('website.enter-hours')).toEqual([
      { entity_type: 'website-reading', entity_id: entering.readingId },
    ]);
    expect(await auditOf('website.dismiss')).toEqual([
      { entity_type: 'website-reading', entity_id: dismissing.readingId },
    ]);
    expect((await websites()).fragments.map((one) => one.place.placeId)).toEqual([
      await placeOf('node/8039'),
    ]);
  });

  it('confirms Places from the list to check in person, each moving to its end, with its entry of the audit log', async () => {
    const kino = await placeOf('node/8042');
    const before = (await websites()).inPerson.map((one) => one.place.placeId);
    const [first] = before;
    expect(before).toContain(kino);
    if (first === undefined || first === kino) throw new Error('The list begins elsewhere.');

    const confirm = (placeId: string) =>
      ask(consoleConfirmPlaceEndpoint, { params: { placeId }, body: {} });
    const head = await confirm(first);
    expect(head.status).toBe(200);
    const middle = (await websites()).inPerson.map((one) => one.place.placeId);
    expect(middle).toEqual([...before.filter((one) => one !== first), first]);

    // The Place whose website is gone, confirmed in person: its status and its hours as they stand.
    const confirmed = await confirm(kino);
    expect(confirmed.status).toBe(200);
    const records = consoleConfirmAnswerSchema.parse(confirmed.body).records;
    expect(records.map((record) => [record.subject.kind, record.state])).toEqual([
      ['confirmed', 'accepted'],
      ['confirmed', 'accepted'],
    ]);
    const after = await websites();
    expect(after.inPerson.map((one) => one.place.placeId)).toEqual([
      ...middle.filter((one) => one !== kino),
      kino,
    ]);
    expect(after.inPerson.at(-1)?.lastConfirmedAt).not.toBeNull();
    expect(await auditOf('place.confirm')).toEqual([
      { entity_type: 'place', entity_id: first },
      { entity_type: 'place', entity_id: kino },
    ]);
  });

  it("keeps no text of a page beyond its fragment in any stored record — the workflow library's own tables too", async () => {
    const tables = await observer.query<{ schema: string; name: string }>(
      `select table_schema as schema, table_name as name from information_schema.tables
        where table_schema in ('places', 'workflows', 'identity', 'notifications', 'platform')
          and table_type = 'BASE TABLE'`,
    );
    expect(tables.rows.some((table) => table.schema === 'workflows')).toBe(true);
    const hits: string[] = [];
    for (const table of tables.rows) {
      for (const sentinel of SENTINELS) {
        const found = await observer.query<{ n: string }>(
          `select count(*) as n from "${table.schema}"."${table.name}" row where row::text like $1`,
          [`%${sentinel}%`],
        );
        if (Number(found.rows[0]?.n ?? 0) > 0)
          hits.push(`${table.schema}.${table.name}: ${sentinel}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

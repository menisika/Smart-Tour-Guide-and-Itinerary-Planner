/**
 * Test only, against the compose environment: saved Routes through the whole
 * API — `POST /api/journal` as a phone sends it, `POST /api/routes/actions`
 * as the web build sends it, and the read endpoints — over a database of its
 * own on the compose Postgres, with the tokens of accounts of the compose
 * Authentication emulator (S1.2-01).
 *
 * A suite of `pnpm test:integration`: a file of `apps/api/integration` calls
 * {@link describeSavedRoutesThroughTheApi} with the helpers of that folder.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  errorEnvelopeSchema,
  type JournalAcknowledgement,
  journalAcknowledgementSchema,
  type JournalEnvelope,
  type PlannedRoute,
  type RouteEntry,
  type RoutePlace,
  ROUTES_JOURNAL_STREAM,
  routeActionAnswerSchema,
  type RouteEndpoint,
  routePageAddressSchema,
  type RouteVersion,
  routeVersionSchema,
  type SavedRoutes,
  savedRoutesSchema,
  type SharedRoute,
  sharedRouteSchema,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../../../app.module.ts';
import { configureApi } from '../../../../configure-api.ts';
import { applyMigrations } from '../../../../migrate.ts';
import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { UnitOfWork } from '../../../../platform/database/index.ts';
import { testConfig } from '../../../../testing/start-api.ts';
import { ROUTE_PLACE_REFERENCES, type StoredOfferedRoute } from '../../planning.api.ts';
import type { RoutePlaceReferences } from '../saved-routes/route-place-references.ts';
import { defaultPlanningSettings } from '../planning.settings.ts';
import { RouteRequestStore } from '../route-request.store.ts';
import { routeRequest } from './requests.ts';
import { onTheStreet, TUESDAY_MORNING } from './town.ts';

const PHONE = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };
const WEB = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };
const SAVED_AT = 1_800_000_000;
/** Where the person who asked stood, coarsened to a cell: off the street, so that no stop is there. */
const POSITION = {
  kind: 'cell',
  centerLatitude: 53.123457,
  centerLongitude: 27.654321,
  sizeMeters: 150,
} as const satisfies RouteEndpoint;

// ── A stored request with three options ─────────────────────────────────────

function placeOf(placeId: string, meters: number): RoutePlace {
  return {
    placeId,
    kindId: 'sight',
    role: 'stop',
    experience: 'outside',
    status: 'open',
    location: onTheStreet(meters),
    names: [{ locale: 'en', name: `Place ${placeId}` }],
  };
}

/** An option along the street of the test town, stopping at the Places named. */
function optionOf(optionNumber: number, placeIds: readonly string[]): StoredOfferedRoute {
  const stops = placeIds.map((placeId, index) => {
    const arriveAt = TUESDAY_MORNING + 600 * (index + 1);
    return {
      type: 'place' as const,
      placeId,
      arriveAt,
      visitStartAt: arriveAt,
      departAt: arriveAt + 300,
      warnings: [],
      why: [],
    };
  });
  const route: PlannedRoute = {
    origin: 'planner',
    travelMode: 'foot',
    optionNumber,
    character: 'classic',
    startAt: TUESDAY_MORNING,
    stops,
    legs: [...stops, null].map(() => ({ travelSeconds: 300 })),
    finishAt: TUESDAY_MORNING + 600 * (stops.length + 1),
  };
  return {
    optionNumber,
    route,
    legLines: route.legs.map((_leg, index) => {
      const from = onTheStreet(100 * index);
      const to = onTheStreet(100 * (index + 1));
      return [
        [from.longitude, from.latitude],
        [to.longitude, to.latitude],
      ];
    }),
    checkedAt: TUESDAY_MORNING - 60,
    places: [...placeIds].sort().map((placeId, index) => placeOf(placeId, 100 * (index + 1))),
    breaks: [],
    travel: null,
  };
}

// ── The suite ───────────────────────────────────────────────────────────────

/** A connection of the test to its database, besides the API's: it sees what was committed. */
interface Observer {
  query(
    statement: string,
    values?: unknown[],
  ): Promise<{ readonly rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

/** What `apps/api/integration` gives the suite: its database and the emulator. */
export interface SavedRoutesHarness {
  /** A database of the test's own on the compose Postgres, created empty: `scratch-database.ts`. */
  readonly createScratchDatabase: () => Promise<{
    readonly url: string;
    readonly pool: (max: number) => Observer;
    readonly drop: () => Promise<void>;
  }>;
  /** The Authentication emulator as a device sees it: `identity-emulator.ts`. */
  readonly emulatorDevice: () => {
    signInAnonymously(): Promise<{ readonly personId: string; readonly token: string }>;
    removeCreatedUsers(): Promise<void>;
  };
  readonly emulatorHost: string;
  readonly projectId: string;
}

export function describeSavedRoutesThroughTheApi(harness: SavedRoutesHarness): void {
  describe('saved Routes through the whole API, against the compose database and Authentication emulator', () => {
    defineSuite(harness);
  });
}

function defineSuite(harness: SavedRoutesHarness): void {
  const { emulatorHost, projectId } = harness;
  const device = harness.emulatorDevice();
  const users: string[] = [];
  let scratch: Awaited<ReturnType<SavedRoutesHarness['createScratchDatabase']>>;
  let app: NestExpressApplication;
  let baseUrl: string;
  let observer: Observer;
  let requestId: string;
  /** A request whose start was taken from the position of the person who asked. */
  let fromPositionId: string;

  /** A registered person: an account with an address and a password, made in the emulator. */
  async function signUpUser(): Promise<{ personId: string; token: string }> {
    const response = await fetch(
      `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: `${randomBytes(8).toString('hex')}@example.test`,
          password: randomBytes(12).toString('hex'),
          returnSecureToken: true,
        }),
      },
    );
    const answer = (await response.json()) as { localId?: string; idToken?: string };
    if (answer.localId === undefined || answer.idToken === undefined) {
      throw new Error(`The emulator made no account: ${JSON.stringify(answer)}`);
    }
    users.push(answer.localId);
    return { personId: answer.localId, token: answer.idToken };
  }

  const headersOf = (token: string, client = PHONE) => ({
    ...client,
    'content-type': 'application/json',
    [AUTHORIZATION_HEADER]: `Bearer ${token}`,
  });

  function sendJournal(token: string, entries: readonly JournalEnvelope[]): Promise<Response> {
    return fetch(`${baseUrl}/api/journal`, {
      method: 'POST',
      headers: headersOf(token),
      body: JSON.stringify({ entries }),
    });
  }

  async function acknowledged(response: Response): Promise<JournalAcknowledgement> {
    expect(response.status).toBe(200);
    return journalAcknowledgementSchema.parse(await response.json());
  }

  async function collection(token: string): Promise<SavedRoutes> {
    const response = await fetch(`${baseUrl}/api/routes`, { headers: headersOf(token) });
    expect(response.status).toBe(200);
    return savedRoutesSchema.parse(await response.json());
  }

  function readVersion(token: string, routeId: string, versionId: string): Promise<Response> {
    return fetch(`${baseUrl}/api/routes/${routeId}/versions/${versionId}`, {
      headers: headersOf(token),
    });
  }

  async function version(token: string, routeId: string, versionId: string): Promise<RouteVersion> {
    const response = await readVersion(token, routeId, versionId);
    expect(response.status).toBe(200);
    return routeVersionSchema.parse(await response.json());
  }

  /** An entry of the stream of saved Routes, as a phone writes it. */
  const entry = (
    deviceId: string,
    sequence: number,
    action: RouteEntry,
    stream = ROUTES_JOURNAL_STREAM,
  ): JournalEnvelope => ({ deviceId, stream, sequence, outingId: null, ...action });

  const created = (
    routeId: string,
    versionId: string,
    parentVersionId: string | null,
    createdAt: number,
    optionNumber = 0,
    request = requestId,
  ): RouteEntry => ({
    type: 'route.version-created',
    version: 1,
    payload: { routeId, versionId, parentVersionId, createdAt, requestId: request, optionNumber },
  });
  const renamed = (routeId: string, name: string | null, renamedAt: number): RouteEntry => ({
    type: 'route.renamed',
    version: 1,
    payload: { routeId, name, renamedAt },
  });
  const deleted = (routeId: string, deletedAt: number): RouteEntry => ({
    type: 'route.deleted',
    version: 1,
    payload: { routeId, deletedAt },
  });

  /** Everything the journal and saved Routes keep, as another connection sees it. */
  async function serverState(): Promise<Record<string, unknown[]>> {
    const rows = async (statement: string): Promise<unknown[]> =>
      (await observer.query(statement)).rows;
    return {
      marks: await rows('select * from journal.stream_mark order by 1, 2, 3'),
      routes: await rows('select * from planning.route order by 1, 2'),
      versions: await rows('select * from planning.route_version order by 1, 2'),
      collection: await rows('select * from planning.saved_route order by 1, 2'),
      persons: await rows('select * from identity.person order by 1'),
    };
  }

  const count = async (table: string, personId: string): Promise<number> => {
    const result = await observer.query(
      `select count(*) as rows from ${table} where person_id = $1`,
      [personId],
    );
    return Number(result.rows[0]?.['rows'] ?? 0);
  };

  beforeAll(async () => {
    scratch = await harness.createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });

    const config: AppConfig = {
      ...testConfig,
      databaseUrl: scratch.url,
      databaseUrlDirect: scratch.url,
      identity: { firebaseProjectId: projectId, firebaseAuthEmulatorHost: emulatorHost },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    configureApi(app, config);
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    observer = scratch.pool(2);

    // A request answered with three options, as the planning service stores one.
    requestId = randomUUID();
    const store = app.get(RouteRequestStore, { strict: false });
    await app.get(UnitOfWork, { strict: false }).run((tx) =>
      store.insert(tx, {
        requestId,
        versions: {
          cityVersion: { cityId: 'test-town', versionId: 'test-town-1' },
          scoreVersions: [],
          plannerConfigId: 'test-config',
        },
        request: routeRequest(),
        settings: defaultPlanningSettings,
        startAt: TUESDAY_MORNING,
        outcome: 'options',
        routes: [
          optionOf(0, ['oak', 'fountain']),
          optionOf(1, ['gallery']),
          optionOf(2, ['cafe', 'oak', 'gallery']),
        ],
        timings: null,
      }),
    );

    // The same Places, from a start the device coarsened to a cell of the position.
    fromPositionId = randomUUID();
    const fromPosition = optionOf(0, ['oak', 'fountain']);
    const [firstLine, ...otherLines] = fromPosition.legLines;
    const centre = [POSITION.centerLongitude, POSITION.centerLatitude] as [number, number];
    await app.get(UnitOfWork, { strict: false }).run((tx) =>
      store.insert(tx, {
        requestId: fromPositionId,
        versions: {
          cityVersion: { cityId: 'test-town', versionId: 'test-town-1' },
          scoreVersions: [],
          plannerConfigId: 'test-config',
        },
        request: routeRequest({ start: POSITION }),
        settings: defaultPlanningSettings,
        startAt: TUESDAY_MORNING,
        outcome: 'options',
        routes: [
          { ...fromPosition, legLines: [[centre, ...(firstLine ?? []).slice(1)], ...otherLines] },
        ],
        timings: null,
      }),
    );
  }, 120_000);

  afterAll(async () => {
    await device.removeCreatedUsers();
    for (const localId of users) {
      await fetch(
        `http://${emulatorHost}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:delete`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
          body: JSON.stringify({ localId }),
        },
      );
    }
    await observer.end();
    await app.close();
    await scratch.drop();
  });

  it('sending the same batch twice changes nothing the second time', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const [first, second] = [randomUUID(), randomUUID()];
    const [v1, v2, v3] = [randomUUID(), randomUUID(), randomUUID()];
    const batch = [
      entry(phone, 1, created(first, v1, null, SAVED_AT, 0)),
      entry(phone, 2, renamed(first, 'Along the river', SAVED_AT + 10)),
      entry(phone, 3, created(first, v2, v1, SAVED_AT + 20, 1)),
      entry(phone, 4, created(second, v3, null, SAVED_AT + 30, 2)),
      entry(phone, 5, deleted(second, SAVED_AT + 40)),
    ];

    const once = await acknowledged(await sendJournal(guest.token, batch));
    const after = await serverState();
    const twice = await acknowledged(await sendJournal(guest.token, batch));

    expect(once).toEqual({
      streams: [{ stream: ROUTES_JOURNAL_STREAM, appliedThrough: 5, refused: null }],
    });
    expect(twice).toEqual(once);
    expect(await serverState()).toEqual(after);
    expect(await count('planning.route_version', guest.personId)).toBe(3);
    expect(await count('planning.route', guest.personId)).toBe(2);
    expect((await collection(guest.token)).routes).toEqual([
      expect.objectContaining({
        routeId: first,
        name: 'Along the river',
        currentVersion: expect.objectContaining({ versionId: v2 }) as unknown,
      }),
    ]);
  });

  it('a batch sent many times at once is applied once', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const routes = [randomUUID(), randomUUID(), randomUUID()];
    const batch = routes.map((routeId, index) =>
      entry(phone, index + 1, created(routeId, randomUUID(), null, SAVED_AT + index, index)),
    );

    const answers = await Promise.all(
      Array.from({ length: 8 }, async () => acknowledged(await sendJournal(guest.token, batch))),
    );

    for (const answer of answers) {
      expect(answer.streams).toEqual([
        { stream: ROUTES_JOURNAL_STREAM, appliedThrough: 3, refused: null },
      ]);
    }
    expect(await count('planning.route_version', guest.personId)).toBe(3);
    expect(await count('identity.person', guest.personId)).toBe(1);
  });

  it('a saved Route whose acknowledgement was lost reaches the server once, with what was written after it', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const route = randomUUID();
    const saved = entry(phone, 1, created(route, randomUUID(), null, SAVED_AT));

    // The answer never reaches the phone, which sends the entry again with the next one.
    await sendJournal(guest.token, [saved]);
    const again = await acknowledged(
      await sendJournal(guest.token, [
        saved,
        entry(phone, 2, renamed(route, 'Kept', SAVED_AT + 5)),
      ]),
    );

    expect(again.streams[0]?.appliedThrough).toBe(2);
    expect(await count('planning.route_version', guest.personId)).toBe(1);
    expect((await collection(guest.token)).routes.map((one) => one.name)).toEqual(['Kept']);
  });

  it('ignores an entry at or below the mark, even one that would change something applied again', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const route = randomUUID();
    // Two renames in one second: the later stands, and the earlier, applied again, would replace it.
    const earlier = entry(phone, 2, renamed(route, 'Earlier', SAVED_AT + 10));
    await acknowledged(
      await sendJournal(guest.token, [
        entry(phone, 1, created(route, randomUUID(), null, SAVED_AT)),
        earlier,
        entry(phone, 3, renamed(route, 'Later', SAVED_AT + 10)),
      ]),
    );

    const late = await acknowledged(await sendJournal(guest.token, [earlier]));

    expect(late.streams[0]).toEqual({
      stream: ROUTES_JOURNAL_STREAM,
      appliedThrough: 3,
      refused: null,
    });
    expect((await collection(guest.token)).routes.map((one) => one.name)).toEqual(['Later']);
  });

  it('makes exactly one record of the person, at the first entry it applies', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const unknownRoute = randomUUID();

    // Refused: nothing is remembered, so no record yet.
    const refused = await acknowledged(
      await sendJournal(guest.token, [entry(phone, 1, renamed(unknownRoute, 'None', SAVED_AT))]),
    );
    expect(refused.streams[0]?.refused?.code).toBe('planning.route-unknown');
    expect(await count('identity.person', guest.personId)).toBe(0);

    await acknowledged(
      await sendJournal(guest.token, [
        entry(phone, 1, created(randomUUID(), randomUUID(), null, SAVED_AT), 'routes-2'),
      ]),
    );
    expect(await count('identity.person', guest.personId)).toBe(1);
  });

  it('Two diverging versions from two devices of one User both survive and the later is current', async () => {
    const user = await signUpUser();
    const [phone, tablet] = [randomUUID(), randomUUID()];
    const route = randomUUID();
    const [first, fromPhone, fromTablet] = [randomUUID(), randomUUID(), randomUUID()];

    await acknowledged(
      await sendJournal(user.token, [entry(phone, 1, created(route, first, null, SAVED_AT, 0))]),
    );
    // Each device makes a version from the first one without a network; the tablet's later.
    const tabletAnswer = await acknowledged(
      await sendJournal(user.token, [
        entry(tablet, 1, created(route, fromTablet, first, SAVED_AT + 120, 2)),
      ]),
    );
    const phoneAnswer = await acknowledged(
      await sendJournal(user.token, [
        entry(phone, 2, created(route, fromPhone, first, SAVED_AT + 60, 1)),
      ]),
    );

    expect(tabletAnswer.streams[0]?.appliedThrough).toBe(1);
    expect(phoneAnswer.streams[0]?.appliedThrough).toBe(2);
    const read = await Promise.all(
      [first, fromPhone, fromTablet].map((versionId) => version(user.token, route, versionId)),
    );
    expect(read.map((one) => [one.parentVersionId, one.route.optionNumber])).toEqual([
      [null, 0],
      [first, 1],
      [first, 2],
    ]);
    const { routes } = await collection(user.token);
    expect(routes).toHaveLength(1);
    expect(routes[0]?.currentVersion.versionId).toBe(fromTablet);
  });

  it('Deleting a Route leaves its versions readable', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const [kept, gone] = [randomUUID(), randomUUID()];
    const [v1, v2] = [randomUUID(), randomUUID()];
    await acknowledged(
      await sendJournal(guest.token, [
        entry(phone, 1, created(gone, v1, null, SAVED_AT, 0)),
        entry(phone, 2, created(gone, v2, v1, SAVED_AT + 10, 1)),
        entry(phone, 3, created(kept, randomUUID(), null, SAVED_AT + 20, 2)),
      ]),
    );

    await acknowledged(
      await sendJournal(guest.token, [entry(phone, 4, deleted(gone, SAVED_AT + 30))]),
    );
    // A version made elsewhere before the delete arrived: kept, and the Route stays deleted.
    const late = randomUUID();
    await acknowledged(
      await sendJournal(guest.token, [
        entry(randomUUID(), 1, created(gone, late, v2, SAVED_AT + 25, 2)),
      ]),
    );

    expect((await collection(guest.token)).routes.map((route) => route.routeId)).toEqual([kept]);
    expect((await version(guest.token, gone, v1)).route.optionNumber).toBe(0);
    expect((await version(guest.token, gone, v2)).parentVersionId).toBe(v1);
    expect((await version(guest.token, gone, late)).parentVersionId).toBe(v2);
  });

  it('answers a version of another person as one that does not exist, and lists none of their Routes', async () => {
    const [owner, other] = [await device.signInAnonymously(), await device.signInAnonymously()];
    const route = randomUUID();
    const versionId = randomUUID();
    await acknowledged(
      await sendJournal(owner.token, [
        entry(randomUUID(), 1, created(route, versionId, null, SAVED_AT)),
      ]),
    );

    const response = await readVersion(other.token, route, versionId);

    expect(response.status).toBe(404);
    expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe(
      'planning.route-version-unknown',
    );
    expect((await collection(other.token)).routes).toEqual([]);
  });

  it('an entry with a coordinate-like field is refused by the schema, and holds its stream alone', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();
    const route = randomUUID();
    const withCoordinate = entry(phone, 2, renamed(route, 'Here', SAVED_AT + 1));
    const here = onTheStreet(0);

    const answer = await acknowledged(
      await sendJournal(guest.token, [
        entry(phone, 1, created(route, randomUUID(), null, SAVED_AT)),
        { ...withCoordinate, payload: { ...withCoordinate.payload, ...here } },
        entry(phone, 3, renamed(route, 'Later', SAVED_AT + 2)),
        entry(phone, 1, created(randomUUID(), randomUUID(), null, SAVED_AT), 'routes-2'),
      ]),
    );

    expect(answer.streams).toEqual([
      {
        stream: ROUTES_JOURNAL_STREAM,
        appliedThrough: 1,
        refused: { sequence: 2, code: 'journal.entry-invalid' },
      },
      { stream: 'routes-2', appliedThrough: 1, refused: null },
    ]);
    expect((await collection(guest.token)).routes.map((one) => one.name)).toEqual([null, null]);
  });

  it('refuses an option the server never offered with its code, and holds the stream there', async () => {
    const guest = await device.signInAnonymously();
    const phone = randomUUID();

    const answer = await acknowledged(
      await sendJournal(guest.token, [
        entry(phone, 1, created(randomUUID(), randomUUID(), null, SAVED_AT, 9)),
        entry(phone, 2, created(randomUUID(), randomUUID(), null, SAVED_AT, 0)),
      ]),
    );

    expect(answer.streams).toEqual([
      {
        stream: ROUTES_JOURNAL_STREAM,
        appliedThrough: 0,
        refused: { sequence: 1, code: 'planning.route-request-unknown' },
      },
    ]);
    expect(await count('planning.route', guest.personId)).toBe(0);
  });

  it('the web build saves, renames and deletes straight, as idempotently, with one record of the person', async () => {
    const guest = await device.signInAnonymously();
    const route = randomUUID();
    const first = randomUUID();
    const act = async (action: RouteEntry) => {
      const response = await fetch(`${baseUrl}/api/routes/actions`, {
        method: 'POST',
        headers: headersOf(guest.token, WEB),
        body: JSON.stringify(action),
      });
      expect(response.status).toBe(200);
      return routeActionAnswerSchema.parse(await response.json());
    };

    const saved = await act(created(route, first, null, SAVED_AT, 1));
    const savedAgain = await act(created(route, first, null, SAVED_AT, 1));
    const named = await act(renamed(route, 'From the browser', SAVED_AT + 10));
    await act(renamed(route, 'From the browser', SAVED_AT + 10));

    expect(savedAgain).toEqual(saved);
    expect(named.route).toMatchObject({
      routeId: route,
      name: 'From the browser',
      savedAt: SAVED_AT,
    });
    expect(await count('planning.route_version', guest.personId)).toBe(1);
    expect(await count('identity.person', guest.personId)).toBe(1);
    expect((await version(guest.token, route, first)).route.optionNumber).toBe(1);

    expect(await act(deleted(route, SAVED_AT + 20))).toEqual({ route: null });
    expect(await act(deleted(route, SAVED_AT + 30))).toEqual({ route: null });
    expect((await collection(guest.token)).routes).toEqual([]);
  });

  it('the web build hears a refusal as its code, and nothing is kept', async () => {
    const guest = await device.signInAnonymously();

    const response = await fetch(`${baseUrl}/api/routes/actions`, {
      method: 'POST',
      headers: headersOf(guest.token, WEB),
      body: JSON.stringify(renamed(randomUUID(), 'Nothing', SAVED_AT)),
    });

    expect(response.status).toBe(404);
    expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe(
      'planning.route-unknown',
    );
    expect(await count('identity.person', guest.personId)).toBe(0);
  });

  it('needs a token on every endpoint of saved Routes and of the journal', async () => {
    const answers = await Promise.all([
      fetch(`${baseUrl}/api/routes`, { headers: PHONE }),
      fetch(`${baseUrl}/api/routes/${randomUUID()}/page`, { headers: PHONE }),
      fetch(`${baseUrl}/api/journal`, {
        method: 'POST',
        headers: { ...PHONE, 'content-type': 'application/json' },
        body: JSON.stringify({
          entries: [entry(randomUUID(), 1, deleted(randomUUID(), SAVED_AT))],
        }),
      }),
    ]);

    for (const response of answers) {
      expect(response.status).toBe(401);
      expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe(
        'access.unauthenticated',
      );
    }
  });

  // ── Route Pages and copies (S1.2-04) ─────────────────────────────────────

  async function pageOf(token: string, routeId: string): Promise<Response> {
    return fetch(`${baseUrl}/api/routes/${routeId}/page`, { headers: headersOf(token) });
  }

  /** The Route Page as anyone reads it: no token, no cookie, the web build's header only. */
  function readPage(pageId: string): Promise<Response> {
    return fetch(`${baseUrl}/api/route-pages/${pageId}`, { headers: WEB });
  }

  async function sharedPage(pageId: string): Promise<SharedRoute> {
    const response = await readPage(pageId);
    expect(response.status).toBe(200);
    return sharedRouteSchema.parse(await response.json());
  }

  /** A Route saved from the request whose start came from the position, and the address of its page. */
  async function savedFromPosition(): Promise<{
    owner: { personId: string; token: string };
    routeId: string;
    versionId: string;
    pageId: string;
  }> {
    const owner = await signUpUser();
    const routeId = randomUUID();
    const versionId = randomUUID();
    await acknowledged(
      await sendJournal(owner.token, [
        entry(randomUUID(), 1, created(routeId, versionId, null, SAVED_AT, 0, fromPositionId)),
      ]),
    );
    const response = await pageOf(owner.token, routeId);
    expect(response.status).toBe(200);
    const { pageId } = routePageAddressSchema.parse(await response.json());
    return { owner, routeId, versionId, pageId };
  }

  const copiedEntry = (
    pageId: string,
    sourceVersionId: string,
    ids = { routeId: randomUUID(), versionId: randomUUID(), requestId: randomUUID() },
  ): RouteEntry => ({
    type: 'route.copied',
    version: 1,
    payload: { ...ids, createdAt: SAVED_AT + 5000, pageId, sourceVersionId },
  });

  it('a Route not yet delivered has no page to share; the server offers one once it holds the Route', async () => {
    const guest = await device.signInAnonymously();
    const routeId = randomUUID();

    const before = await pageOf(guest.token, routeId);
    expect(before.status).toBe(404);
    expect(errorEnvelopeSchema.parse(await before.json()).error.code).toBe(
      'planning.route-unknown',
    );

    await acknowledged(
      await sendJournal(guest.token, [
        entry(randomUUID(), 1, created(routeId, randomUUID(), null, SAVED_AT)),
      ]),
    );
    const after = await pageOf(guest.token, routeId);
    expect(after.status).toBe(200);
    const { pageId } = routePageAddressSchema.parse(await after.json());
    expect(pageId).not.toBe(routeId);
  });

  it('the anonymous read of a Route returns its current version with its edit date, no request data, and no leg touching the position', async () => {
    const { owner, routeId, versionId, pageId } = await savedFromPosition();
    const later = randomUUID();
    await acknowledged(
      await sendJournal(owner.token, [
        entry(
          randomUUID(),
          1,
          created(routeId, later, versionId, SAVED_AT + 700, 0, fromPositionId),
        ),
      ]),
    );

    const response = await readPage(pageId);
    expect(response.status).toBe(200);
    const text = await response.text();
    const shown = sharedRouteSchema.parse(JSON.parse(text));

    const current = await version(owner.token, routeId, later);
    expect(shown.versionId).toBe(later);
    expect(shown.editedAt).toBe(SAVED_AT + 700);
    expect(shown.stops).toEqual(current.route.stops);
    for (const key of ['request', 'requestId', 'travel', 'violations']) {
      expect(Object.keys(shown)).not.toContain(key);
    }
    expect(text).not.toContain('member-1');
    // The start came from the position: neither it nor the leg that touches it is there.
    expect(shown.start).toBeNull();
    expect(shown.legs[0]).toBeNull();
    expect(shown.legLines[0]).toBeNull();
    expect(text).not.toContain(String(POSITION.centerLatitude));
    expect(text).not.toContain(String(POSITION.centerLongitude));
    // The finish was picked on the map: it is Route data, and is shown.
    expect(shown.finish).not.toBeNull();
  });

  it('a page of a deleted Route says so, and an unknown page says it is unknown', async () => {
    const { owner, routeId, pageId } = await savedFromPosition();
    await acknowledged(
      await sendJournal(owner.token, [entry(randomUUID(), 1, deleted(routeId, SAVED_AT + 10))]),
    );

    const gone = await readPage(pageId);
    expect(gone.status).toBe(410);
    expect(errorEnvelopeSchema.parse(await gone.json()).error.code).toBe(
      'planning.route-page-deleted',
    );
    const unknown = await readPage(randomUUID());
    expect(unknown.status).toBe(404);
    expect(errorEnvelopeSchema.parse(await unknown.json()).error.code).toBe(
      'planning.route-page-unknown',
    );
    expect((await pageOf(owner.token, routeId)).status).toBe(404);
  });

  it("Take a copy makes the server copy the version into the recipient's collection, a Guest's and a User's, unchanged after the original is edited and deleted", async () => {
    const { owner, routeId, versionId, pageId } = await savedFromPosition();
    const page = await sharedPage(pageId);
    const guest = await device.signInAnonymously();
    const user = await signUpUser();

    // A Guest's phone, through its journal.
    const byGuest = { routeId: randomUUID(), versionId: randomUUID(), requestId: randomUUID() };
    await acknowledged(
      await sendJournal(guest.token, [
        entry(randomUUID(), 1, copiedEntry(pageId, versionId, byGuest)),
      ]),
    );
    // A User on the web build, straight.
    const byUser = { routeId: randomUUID(), versionId: randomUUID(), requestId: randomUUID() };
    const acted = await fetch(`${baseUrl}/api/routes/actions`, {
      method: 'POST',
      headers: headersOf(user.token, WEB),
      body: JSON.stringify(copiedEntry(pageId, versionId, byUser)),
    });
    expect(acted.status).toBe(200);
    expect(routeActionAnswerSchema.parse(await acted.json()).route?.routeId).toBe(byUser.routeId);

    const guestCopy = await version(guest.token, byGuest.routeId, byGuest.versionId);
    const userCopy = await version(user.token, byUser.routeId, byUser.versionId);
    expect((await collection(guest.token)).routes.map((route) => route.routeId)).toEqual([
      byGuest.routeId,
    ]);
    for (const copy of [guestCopy, userCopy]) {
      expect(copy.route.stops).toEqual(page.stops);
      expect(copy.request.members.map((member) => member.memberId)).toEqual(['copy']);
      expect(JSON.stringify(copy)).not.toContain(String(POSITION.centerLatitude));
    }
    expect(await count('identity.person', guest.personId)).toBe(1);

    // The original is edited, renamed and deleted: the copies stay as they were.
    const ownersPhone = randomUUID();
    await acknowledged(
      await sendJournal(owner.token, [
        entry(ownersPhone, 1, created(routeId, randomUUID(), versionId, SAVED_AT + 9000, 1)),
        entry(ownersPhone, 2, renamed(routeId, 'Changed', SAVED_AT + 9100)),
        entry(ownersPhone, 3, deleted(routeId, SAVED_AT + 9200)),
      ]),
    );
    expect(await version(guest.token, byGuest.routeId, byGuest.versionId)).toEqual(guestCopy);
    expect(await version(user.token, byUser.routeId, byUser.versionId)).toEqual(userCopy);
    expect((await collection(user.token)).routes.map((route) => route.routeId)).toEqual([
      byUser.routeId,
    ]);
    // The copy has a page of its own, and it still shows.
    const own = routePageAddressSchema.parse(
      await (await pageOf(user.token, byUser.routeId)).json(),
    );
    expect(own.pageId).not.toBe(pageId);
    expect((await sharedPage(own.pageId)).stops).toEqual(page.stops);
  });

  it('says which Places a saved Route version, a copy and so a Route Page refer to, and no other (S1.3-04)', async () => {
    const { owner, routeId, versionId, pageId } = await savedFromPosition();
    const saved = await version(owner.token, routeId, versionId);
    const named = saved.places.map((place) => place.placeId);
    expect(named.length).toBeGreaterThan(0);
    const references = app.get<RoutePlaceReferences>(ROUTE_PLACE_REFERENCES, { strict: false });

    expect([...(await references.referredPlaces([...named, '999999']))].sort()).toEqual(
      [...new Set(named)].sort(),
    );
    // A copy taken from the page refers to the same Places, through a version of its own.
    const guest = await device.signInAnonymously();
    const copy = { routeId: randomUUID(), versionId: randomUUID(), requestId: randomUUID() };
    await acknowledged(
      await sendJournal(guest.token, [
        entry(randomUUID(), 1, copiedEntry(pageId, versionId, copy)),
      ]),
    );
    expect((await references.referredPlaces(named)).size).toBe(new Set(named).size);
    expect(await references.referredPlaces([])).toEqual(new Set());
  });

  it('refuses a copy of a version its page never showed, and keeps nothing', async () => {
    const { pageId } = await savedFromPosition();
    const guest = await device.signInAnonymously();

    const response = await fetch(`${baseUrl}/api/routes/actions`, {
      method: 'POST',
      headers: headersOf(guest.token, WEB),
      body: JSON.stringify(copiedEntry(pageId, randomUUID())),
    });

    expect(response.status).toBe(422);
    expect(errorEnvelopeSchema.parse(await response.json()).error.code).toBe(
      'planning.route-copy-invalid',
    );
    expect(await count('planning.route', guest.personId)).toBe(0);
  });

  it("serves the picture of a page's link preview as a PNG, without any header, and none for a page that is gone", async () => {
    const { owner, routeId, pageId } = await savedFromPosition();

    const picture = await fetch(`${baseUrl}/r/${pageId}/preview.png`);
    expect(picture.status).toBe(200);
    expect(picture.headers.get('content-type')).toBe('image/png');
    const bytes = Buffer.from(await picture.arrayBuffer());
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');

    expect((await fetch(`${baseUrl}/r/${randomUUID()}/preview.png`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/r/not-a-page/preview.png`)).status).toBe(404);
    await acknowledged(
      await sendJournal(owner.token, [entry(randomUUID(), 1, deleted(routeId, SAVED_AT + 10))]),
    );
    expect((await fetch(`${baseUrl}/r/${pageId}/preview.png`)).status).toBe(410);
  });
}

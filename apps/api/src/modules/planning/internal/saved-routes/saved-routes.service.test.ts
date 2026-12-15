import { randomUUID } from 'node:crypto';

import {
  COPY_MEMBER_ID,
  copiedVersionOf,
  type JournalEntryType,
  type PlannedRoute,
  type RouteEntry,
  routeEntryTypes,
  type RouteVersion,
  routePageIdSchema,
  routeVersionSchema,
  savedRoutesSchema,
  type SharedRoute,
  sharedRouteOf,
  sharedRouteSchema,
} from '@promenade/contracts';
import { sampleCoherentRouteVersions, sampleRouteVersions } from '@promenade/contracts/testing';
import { describe, expect, it } from 'vitest';

import type { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { ApiError } from '../../../../platform/http/index.ts';
import type {
  JournalApi,
  JournalEntryContext,
  JournalEntryHandler,
} from '../../../journal/index.ts';
import type { RouteEditingService } from '../editing/route-editing.service.ts';
import { LoadedCities } from '../loaded-cities.ts';
import { defaultPlanningSettings } from '../planning.settings.ts';
import type { RouteRequestStore } from '../route-request.store.ts';
import { RoutePagesService } from '../route-pages/route-pages.service.ts';
import { MemorySavedRoutes } from '../testing/saved-routes.ts';
import { PlacesDouble, TOWN_ID, TUESDAY_MORNING } from '../testing/town.ts';
import type { OfferedOption } from './route-versions.ts';
import { type SavedRouteEntry, SavedRoutesService } from './saved-routes.service.ts';
import { photosDouble } from '../testing/photos.ts';

/**
 * Saved Routes over memory (`EDT-6`, `EDT-8`, `EDT-7`, `CAT-1`; ADR-0017,
 * point 4): what the entries do to the Routes, the versions and the
 * collection of a person, what the Route Page of a Route shows, and a copy
 * taken from one, by the journal and by the web build's endpoint. The same rules
 * against Postgres, through the whole API, are the integration suite of
 * saved Routes.
 */

const USER = 'user-2c91';
const OTHER = 'guest-7f3a';
const PHONE = '0f0b5a3c-6d1e-4b7a-9c2d-3e4f5a6b7c8d';
const TABLET = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ROUTE = 'c1a2b3c4-d5e6-4f70-8192-a3b4c5d6e7f8';
const FIRST = '11111111-1111-4111-8111-111111111111';
const FROM_PHONE = '22222222-2222-4222-8222-222222222222';
const FROM_TABLET = '33333333-3333-4333-8333-333333333333';
const LATER = '44444444-4444-4444-8444-444444444444';
const SAVED_AT = 1_800_000_000;
const UNKNOWN_PAGE = '77777777-7777-4777-8777-777777777777';

/** Options of a stored request, from versions the planner made: every line, nothing broken. */
const planned = sampleRouteVersions(20261206, 60).filter(
  (version) => version.route.origin === 'planner',
);

function optionOf(version: RouteVersion, optionNumber: number, requestId: string): OfferedOption {
  return {
    requestId,
    request: version.request,
    versions: version.versions,
    offered: {
      optionNumber,
      route: { ...version.route, optionNumber },
      legLines: version.legLines.map((line) => line ?? []),
      checkedAt: version.checkedAt,
      places: version.places,
      breaks: version.breaks,
      travel: null,
    },
  };
}

const REQUEST = '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d';
const options = [0, 1, 2].map((optionNumber) => {
  const version = planned[optionNumber];
  if (version === undefined) throw new Error('The sample has fewer versions the planner made.');
  return optionOf(version, optionNumber, REQUEST);
});

const created = (
  versionId: string,
  parentVersionId: string | null,
  createdAt: number,
  optionNumber = 0,
  routeId = ROUTE,
): SavedRouteEntry => ({
  type: 'route.version-created',
  version: 1,
  payload: { routeId, versionId, parentVersionId, createdAt, requestId: REQUEST, optionNumber },
});

const renamed = (name: string | null, renamedAt: number, routeId = ROUTE): SavedRouteEntry => ({
  type: 'route.renamed',
  version: 1,
  payload: { routeId, name, renamedAt },
});

const deleted = (deletedAt: number, routeId = ROUTE): SavedRouteEntry => ({
  type: 'route.deleted',
  version: 1,
  payload: { routeId, deletedAt },
});

interface Stage {
  readonly memory: MemorySavedRoutes;
  readonly service: SavedRoutesService;
  readonly pages: RoutePagesService;
  /** Sends one entry through the handler the service registered with the journal, from a device. */
  readonly send: (personId: string, entry: SavedRouteEntry, deviceId?: string) => Promise<unknown>;
  readonly registered: readonly JournalEntryType[];
}

/** The clock of the city of every sampled version, as the places module would name it. */
const CITY_CLOCK = 'Etc/GMT-3';

function stage(
  options_: {
    readonly places?: PlacesDouble;
    readonly photos?: ReturnType<typeof photosDouble>;
  } = {},
): Stage {
  const memory = new MemorySavedRoutes();
  for (const option of options) memory.offer(option, defaultPlanningSettings);
  const pages = new RoutePagesService(
    memory.store,
    memory.database as unknown as Database,
    { cityTimeZone: () => Promise.resolve(CITY_CLOCK) },
    options_.photos ?? photosDouble(),
  );

  const handlers = new Map<JournalEntryType, JournalEntryHandler<JournalEntryType>>();
  const journal: JournalApi = {
    registerHandler: (type, handler) => {
      handlers.set(type, handler as unknown as JournalEntryHandler<JournalEntryType>);
    },
  };
  const service = new SavedRoutesService(
    memory.store,
    memory.database as unknown as Database,
    memory.unitOfWork as unknown as UnitOfWork,
    new LoadedCities(options_.places ?? new PlacesDouble()),
    // Edits are replayed by their own service, which `pnpm test:integration` runs against the planner pool.
    {
      replay: () => Promise.resolve({ ok: false, code: 'planning.route-edit-invalid' }),
    } as unknown as RouteEditingService,
    memory.requests as RouteRequestStore,
    pages,
    defaultPlanningSettings,
    memory.identity,
    journal,
  );
  service.onModuleInit();

  let sequence = 0;
  const send = (personId: string, entry: SavedRouteEntry, deviceId = PHONE) =>
    memory.unitOfWork.run((tx) => {
      sequence += 1;
      const handler = handlers.get(entry.type);
      if (handler === undefined) throw new Error(`No handler for ${entry.type}.`);
      const context: JournalEntryContext = {
        personId,
        deviceId,
        stream: 'routes',
        sequence,
        outingId: null,
      };
      return handler(tx, entry, context);
    });
  return { memory, service, pages, send, registered: [...handlers.keys()] };
}

describe('the journal hands the entries about saved Routes to planning', () => {
  it('registers a handler for each of its types', () => {
    expect(stage().registered).toEqual([...routeEntryTypes]);
  });
});

describe('saving a Route', () => {
  it('a first version saves a new Route into the collection, built from the option it names', async () => {
    const { service, send } = stage();

    expect(await send(USER, created(FIRST, null, SAVED_AT, 1))).toEqual({ applied: true });

    const collection = savedRoutesSchema.parse(await service.collection(USER));
    expect(collection.routes).toEqual([
      {
        routeId: ROUTE,
        name: null,
        savedAt: SAVED_AT,
        currentVersion: expect.objectContaining({
          versionId: FIRST,
          parentVersionId: null,
        }) as unknown,
      },
    ]);
    const version = routeVersionSchema.parse(await service.version(USER, ROUTE, FIRST));
    const option = options[1];
    expect(version).toEqual({
      routeId: ROUTE,
      versionId: FIRST,
      parentVersionId: null,
      createdAt: SAVED_AT,
      requestId: REQUEST,
      request: option?.request,
      versions: option?.versions,
      checkedAt: option?.offered.checkedAt,
      route: option?.offered.route,
      legLines: option?.offered.legLines,
      violations: [],
      places: option?.offered.places,
      breaks: option?.offered.breaks,
    });
  });

  it('summarises the current version for the collection', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT, 2));

    const [saved] = (await service.collection(USER)).routes;
    const option = options[2];
    if (option === undefined) throw new Error('No option 2.');
    const { route } = option.offered;
    expect(saved?.currentVersion).toEqual({
      versionId: FIRST,
      parentVersionId: null,
      createdAt: SAVED_AT,
      cityId: option.request.cityId,
      travelMode: route.travelMode,
      character: route.character,
      startAt: route.startAt,
      finishAt: route.finishAt,
      placeCount: route.stops.filter((stop) => stop.type === 'place').length,
      origin: 'planner',
      violationCount: 0,
    });
  });

  it('the same version applied again changes nothing', async () => {
    const { memory, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));
    const before = structuredClone(memory.state);

    expect(await send(USER, created(FIRST, null, SAVED_AT + 60, 2))).toEqual({ applied: true });

    expect(memory.state).toEqual(before);
  });

  it('keeps the Routes of each person apart, under the same identifiers', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT, 0));
    await send(OTHER, created(FIRST, null, SAVED_AT + 1, 1));

    const ofUser = await service.version(USER, ROUTE, FIRST);
    const ofOther = await service.version(OTHER, ROUTE, FIRST);

    expect(ofUser.route).toEqual(options[0]?.offered.route);
    expect(ofOther.route).toEqual(options[1]?.offered.route);
    expect((await service.collection(OTHER)).routes.map((route) => route.savedAt)).toEqual([
      SAVED_AT + 1,
    ]);
  });

  it('lists the collection with the Route saved last first', async () => {
    const { service, send } = stage();
    const routes = [
      'a0000000-0000-4000-8000-000000000001',
      'a0000000-0000-4000-8000-000000000002',
      'a0000000-0000-4000-8000-000000000003',
    ];
    await send(USER, created(FIRST, null, SAVED_AT + 10, 0, routes[0]));
    await send(USER, created(FROM_PHONE, null, SAVED_AT + 30, 0, routes[1]));
    await send(USER, created(FROM_TABLET, null, SAVED_AT + 10, 0, routes[2]));

    expect((await service.collection(USER)).routes.map((route) => route.routeId)).toEqual([
      routes[1],
      routes[2],
      routes[0],
    ]);
  });
});

describe('versions of a Route', () => {
  it('Two diverging versions from two devices of one User both survive and the later is current', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT, 0), PHONE);

    // Both devices make a version from the first one; the tablet's clock is later.
    await send(USER, created(FROM_TABLET, FIRST, SAVED_AT + 120, 2), TABLET);
    await send(USER, created(FROM_PHONE, FIRST, SAVED_AT + 60, 1), PHONE);

    const fromPhone = await service.version(USER, ROUTE, FROM_PHONE);
    const fromTablet = await service.version(USER, ROUTE, FROM_TABLET);
    expect(fromPhone.parentVersionId).toBe(FIRST);
    expect(fromPhone.route).toEqual(options[1]?.offered.route);
    expect(fromTablet.parentVersionId).toBe(FIRST);
    expect(fromTablet.route).toEqual(options[2]?.offered.route);
    expect((await service.version(USER, ROUTE, FIRST)).route).toEqual(options[0]?.offered.route);
    const [saved] = (await service.collection(USER)).routes;
    expect(saved?.currentVersion.versionId).toBe(FROM_TABLET);
  });

  it('a version made from another one is never current, whatever the clocks said', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));
    // Made from the first one on a device whose clock was behind.
    await send(USER, created(LATER, FIRST, SAVED_AT - 3600, 1));

    const [saved] = (await service.collection(USER)).routes;
    expect(saved?.currentVersion.versionId).toBe(LATER);
  });

  it('refuses a version whose parent is no version of that Route of the person', async () => {
    const { memory, send } = stage();
    const otherRoute = 'b0000000-0000-4000-8000-000000000001';
    await send(USER, created(FIRST, null, SAVED_AT));
    await send(USER, created(FROM_PHONE, null, SAVED_AT, 0, otherRoute));
    await send(OTHER, created(FROM_TABLET, null, SAVED_AT));
    const before = structuredClone(memory.state);

    const outcomes = [
      // The parent belongs to another Route of the person.
      await send(USER, created(LATER, FROM_PHONE, SAVED_AT + 60)),
      // The parent belongs to another person.
      await send(USER, created(LATER, FROM_TABLET, SAVED_AT + 60)),
      // The parent does not exist.
      await send(USER, created(LATER, '55555555-5555-4555-8555-555555555555', SAVED_AT + 60)),
    ];

    expect(outcomes).toEqual(
      Array(3).fill({ applied: false, code: 'planning.route-version-unknown' }),
    );
    expect(memory.state).toEqual(before);
  });

  it('refuses a version with a parent for a Route the person does not have', async () => {
    const { memory, send } = stage();
    await send(OTHER, created(FIRST, null, SAVED_AT));
    const before = structuredClone(memory.state);

    expect(await send(USER, created(LATER, FIRST, SAVED_AT + 60))).toEqual({
      applied: false,
      code: 'planning.route-unknown',
    });
    expect(memory.state).toEqual(before);
  });

  it('refuses a version of an option the server never offered', async () => {
    const { memory, send } = stage();
    const before = structuredClone(memory.state);

    expect(await send(USER, created(FIRST, null, SAVED_AT, 7))).toEqual({
      applied: false,
      code: 'planning.route-request-unknown',
    });
    expect(memory.state).toEqual(before);
  });

  it('answers a version of another Route, or of another person, as one that does not exist', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));

    await expect(service.version(OTHER, ROUTE, FIRST)).rejects.toMatchObject({
      code: 'planning.route-version-unknown',
    });
    await expect(
      service.version(USER, 'b0000000-0000-4000-8000-000000000001', FIRST),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe('renaming a Route', () => {
  it('the name with the latest time stands, whatever order the renames arrive in', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));

    await send(USER, renamed('Evening walk', SAVED_AT + 300), TABLET);
    await send(USER, renamed('Morning walk', SAVED_AT + 100), PHONE);

    expect((await service.collection(USER)).routes[0]?.name).toBe('Evening walk');
  });

  it('a rename as late as the name it meets replaces it, and no name takes the name away', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));

    await send(USER, renamed('First', SAVED_AT + 100));
    await send(USER, renamed('Second', SAVED_AT + 100));
    expect((await service.collection(USER)).routes[0]?.name).toBe('Second');

    await send(USER, renamed(null, SAVED_AT + 200));
    expect((await service.collection(USER)).routes[0]?.name).toBeNull();
  });

  it('refuses to rename a Route the person does not have', async () => {
    const { send } = stage();
    await send(OTHER, created(FIRST, null, SAVED_AT));

    expect(await send(USER, renamed('Mine', SAVED_AT + 1))).toEqual({
      applied: false,
      code: 'planning.route-unknown',
    });
  });
});

describe('deleting a Route', () => {
  it('Deleting a Route leaves its versions readable', async () => {
    const { service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT, 0));
    await send(USER, created(LATER, FIRST, SAVED_AT + 60, 1));

    expect(await send(USER, deleted(SAVED_AT + 120))).toEqual({ applied: true });

    expect((await service.collection(USER)).routes).toEqual([]);
    expect((await service.version(USER, ROUTE, FIRST)).route).toEqual(options[0]?.offered.route);
    expect((await service.version(USER, ROUTE, LATER)).route).toEqual(options[1]?.offered.route);
  });

  it('a deleted Route stays deleted: a later version or rename is kept and does not bring it back', async () => {
    const { memory, service, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));
    await send(USER, deleted(SAVED_AT + 120));

    expect(await send(USER, created(LATER, FIRST, SAVED_AT + 180, 2), TABLET)).toEqual({
      applied: true,
    });
    expect(await send(USER, renamed('Kept', SAVED_AT + 240))).toEqual({ applied: true });
    // A first version under the same identifier, from a device that never heard of the delete.
    expect(await send(USER, created(FROM_PHONE, null, SAVED_AT + 300))).toEqual({ applied: true });

    expect((await service.collection(USER)).routes).toEqual([]);
    expect((await service.version(USER, ROUTE, LATER)).parentVersionId).toBe(FIRST);
    expect(memory.routeOf(USER, ROUTE)).toMatchObject({
      name: 'Kept',
      deletedAt: SAVED_AT + 120,
    });
  });

  it('deleting it again changes nothing', async () => {
    const { memory, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));
    await send(USER, deleted(SAVED_AT + 120));
    const before = structuredClone(memory.state);

    expect(await send(USER, deleted(SAVED_AT + 500))).toEqual({ applied: true });

    expect(memory.state).toEqual(before);
  });

  it('refuses to delete a Route the person does not have', async () => {
    const { send } = stage();

    expect(await send(USER, deleted(SAVED_AT))).toEqual({
      applied: false,
      code: 'planning.route-unknown',
    });
  });
});

describe('a Route action of the web build', () => {
  const web = (entry: SavedRouteEntry): RouteEntry => entry;

  it('saves, renames and deletes as the journal does, answers with the Route as the collection holds it, and makes the record of the person', async () => {
    const { memory, service } = stage();

    const saved = await service.applyAction(USER, web(created(FIRST, null, SAVED_AT)));
    const named = await service.applyAction(USER, web(renamed('By the river', SAVED_AT + 10)));
    const gone = await service.applyAction(USER, web(deleted(SAVED_AT + 20)));

    expect(saved.route).toMatchObject({ routeId: ROUTE, name: null, savedAt: SAVED_AT });
    expect(named.route).toMatchObject({ routeId: ROUTE, name: 'By the river' });
    expect(gone).toEqual({ route: null });
    expect(memory.state.persons).toEqual([USER]);
  });

  it('is idempotent by the identifiers of the version and of the Route: sent twice, it changes nothing and answers the same', async () => {
    const { memory, service } = stage();
    const entries = [created(FIRST, null, SAVED_AT), renamed('Twice', SAVED_AT + 10)];

    const first = [];
    for (const entry of entries) first.push(await service.applyAction(USER, web(entry)));
    const before = structuredClone(memory.state);
    const second = [];
    for (const entry of entries) second.push(await service.applyAction(USER, web(entry)));

    expect(memory.state).toEqual(before);
    expect(second.at(-1)).toEqual(first.at(-1));
  });

  it('answers a refusal with its code and keeps nothing, not even the record of the person', async () => {
    const { memory, service } = stage();

    const refusal = service.applyAction(USER, web(renamed('Nothing', SAVED_AT)));

    await expect(refusal).rejects.toBeInstanceOf(ApiError);
    await expect(refusal).rejects.toMatchObject({ code: 'planning.route-unknown' });
    expect(memory.state.persons).toEqual([]);
  });
});

describe('an option stored before its Places were kept with it', () => {
  it('takes its Places from the published version of its city, by identifier, rather than refuse', async () => {
    const { service, memory, send } = stage();
    const stop = (placeId: string, at: number) => ({
      type: 'place' as const,
      placeId,
      arriveAt: at,
      visitStartAt: at,
      departAt: at + 600,
      warnings: [],
      why: [],
    });
    const route: PlannedRoute = {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber: 5,
      character: 'classic',
      startAt: TUESDAY_MORNING,
      stops: [stop('gallery', TUESDAY_MORNING + 300), stop('fountain', TUESDAY_MORNING + 1200)],
      legs: [{ travelSeconds: 300 }, { travelSeconds: 300 }, { travelSeconds: 300 }],
      finishAt: TUESDAY_MORNING + 2100,
    };
    const base = options[0];
    if (base === undefined) throw new Error('No option.');
    memory.offer({
      ...base,
      request: { ...base.request, cityId: TOWN_ID, travelMode: 'foot' },
      offered: {
        optionNumber: 5,
        route,
        legLines: Array(3).fill([
          [27.5, 53.9],
          [27.6, 53.9],
        ]),
        checkedAt: TUESDAY_MORNING,
        places: null,
        breaks: null,
        travel: null,
      },
    });

    expect(await send(USER, created(FIRST, null, SAVED_AT, 5))).toEqual({ applied: true });

    const version = routeVersionSchema.parse(await service.version(USER, ROUTE, FIRST));
    expect(version.places.map((place) => place.placeId)).toEqual(['fountain', 'gallery']);
    expect(version.breaks).toEqual([]);
  });
});

describe('the Route Page of a saved Route', () => {
  it('a Route not yet delivered has no page, a saved one has one, and a deleted one has none to offer', async () => {
    const { pages, send } = stage();

    await expect(pages.address(USER, ROUTE)).rejects.toMatchObject({
      code: 'planning.route-unknown',
    });
    await send(USER, created(FIRST, null, SAVED_AT));
    const { pageId } = await pages.address(USER, ROUTE);
    expect(routePageIdSchema.parse(pageId)).toBe(pageId);
    // Another person's Route is not theirs to share.
    await expect(pages.address(OTHER, ROUTE)).rejects.toMatchObject({
      code: 'planning.route-unknown',
    });

    await send(USER, deleted(SAVED_AT + 10));
    await expect(pages.address(USER, ROUTE)).rejects.toMatchObject({
      code: 'planning.route-unknown',
    });
  });

  it('shows the current version with the date of its edit and its name, and nothing of its request', async () => {
    const { pages, send, service } = stage();
    await send(USER, created(FIRST, null, SAVED_AT, 0));
    await send(USER, created(LATER, FIRST, SAVED_AT + 500, 2));
    await send(USER, renamed('By the river', SAVED_AT + 600));
    const { pageId } = await pages.address(USER, ROUTE);

    const shown = sharedRouteSchema.parse(await pages.shared(pageId));

    const current = await service.version(USER, ROUTE, LATER);
    expect(shown).toEqual(
      sharedRouteOf(current, { pageId, name: 'By the river', timeZone: CITY_CLOCK }),
    );
    expect(shown.timeZone).toBe(CITY_CLOCK);
    expect(shown.editedAt).toBe(SAVED_AT + 500);
    expect(shown.versionId).toBe(LATER);
    expect(Object.keys(shown)).not.toContain('request');
    expect(Object.keys(shown)).not.toContain('requestId');
  });

  it('shows each Place with the photograph the base holds for it when the page is read, and lists them (S1.11-01)', async () => {
    const first = stage();
    await first.send(USER, created(FIRST, null, SAVED_AT, 0));
    const saved = await first.service.version(USER, ROUTE, FIRST);
    const [photographedPlace] = saved.places;
    if (photographedPlace === undefined) throw new Error('The sample names Places.');
    const photo = {
      url: 'https://photos.promenade.test/a-330.jpg',
      largeUrl: 'https://photos.promenade.test/a-1280.jpg',
      author: 'A. Photographer',
      licence: 'CC0',
      licenceUrl: null,
      sourcePage: 'https://photos.promenade.test/File:A.jpg',
    };
    const { pages, send } = stage({
      photos: photosDouble(new Map([[photographedPlace.placeId, photo]])),
    });
    await send(USER, created(FIRST, null, SAVED_AT, 0));
    const { pageId } = await pages.address(USER, ROUTE);

    const shown = sharedRouteSchema.parse(await pages.shared(pageId));

    expect(shown.photos).toEqual([{ placeId: photographedPlace.placeId, ...photo }]);
    for (const place of shown.places) {
      expect(place.photo).toEqual(place.placeId === photographedPlace.placeId ? photo : undefined);
    }
  });

  it('says a page is unknown, or that its Route was deleted, by their codes', async () => {
    const { pages, send } = stage();
    await send(USER, created(FIRST, null, SAVED_AT));
    const { pageId } = await pages.address(USER, ROUTE);

    await expect(pages.shared(UNKNOWN_PAGE)).rejects.toMatchObject({
      code: 'planning.route-page-unknown',
    });
    await send(USER, deleted(SAVED_AT + 10));
    await expect(pages.shared(pageId)).rejects.toMatchObject({
      code: 'planning.route-page-deleted',
    });
    expect(await pages.read(pageId)).toEqual({ ok: false, code: 'planning.route-page-deleted' });
  });
});

describe('taking a copy of a shared Route', () => {
  const COPY = 'd2b3c4d5-e6f7-4a81-9b2c-d3e4f5a6b7c8';
  const COPY_VERSION = '55555555-5555-4555-8555-555555555555';
  const COPY_REQUEST = '66666666-6666-4666-8666-666666666666';
  const TAKEN_AT = SAVED_AT + 1000;

  const copied = (
    pageId: string,
    sourceVersionId = FIRST,
    ids: { routeId?: string; versionId?: string; requestId?: string } = {},
  ): SavedRouteEntry => ({
    type: 'route.copied',
    version: 1,
    payload: {
      routeId: ids.routeId ?? COPY,
      versionId: ids.versionId ?? COPY_VERSION,
      requestId: ids.requestId ?? COPY_REQUEST,
      createdAt: TAKEN_AT,
      pageId,
      sourceVersionId,
    },
  });

  /**
   * The Route shared: planned on foot — the only Travel Mode offered yet —
   * with every stop at its Place, and a start taken from the position of the
   * person who asked, which the page and the copy leave out.
   */
  const SHARED_REQUEST = '88888888-8888-4888-8888-888888888888';
  const original = sampleCoherentRouteVersions(20261207, 200).find(
    (version) =>
      version.route.origin === 'planner' &&
      version.route.travelMode === 'foot' &&
      version.request.start.kind === 'cell' &&
      version.route.stops.length >= 2,
  );

  async function shared(stage_: Stage): Promise<{ pageId: string; page: SharedRoute }> {
    if (original === undefined) throw new Error('The sample has no Route on foot from a position.');
    stage_.memory.offer(optionOf(original, 0, SHARED_REQUEST), defaultPlanningSettings);
    await stage_.send(USER, {
      type: 'route.version-created',
      version: 1,
      payload: {
        routeId: ROUTE,
        versionId: FIRST,
        parentVersionId: null,
        createdAt: SAVED_AT,
        requestId: SHARED_REQUEST,
        optionNumber: 0,
      },
    });
    const { pageId } = await stage_.pages.address(USER, ROUTE);
    return { pageId, page: await stage_.pages.shared(pageId) };
  }

  it("lands in the recipient's collection as a new Route, the version the device builds from the page, with a request of its own", async () => {
    const staged = stage();
    const { memory, service, send } = staged;
    const { pageId, page } = await shared(staged);

    expect(await send(OTHER, copied(pageId))).toEqual({ applied: true });

    const { routes } = await service.collection(OTHER);
    expect(routes.map((route) => route.routeId)).toEqual([COPY]);
    const copy = routeVersionSchema.parse(await service.version(OTHER, COPY, COPY_VERSION));
    expect(copy).toEqual(
      copiedVersionOf(page, {
        routeId: COPY,
        versionId: COPY_VERSION,
        requestId: COPY_REQUEST,
        createdAt: TAKEN_AT,
      }),
    );
    expect(copy.request.members).toEqual([
      { memberId: COPY_MEMBER_ID, interests: [], dealbreakers: [], pace: 'normal' },
    ]);
    // Nothing of where the person who shared it was.
    const { start } = original?.request ?? {};
    if (start?.kind !== 'cell') throw new Error('The original starts at a position.');
    expect(JSON.stringify(copy)).not.toContain(String(start.centerLatitude));
    expect(copy.request.start.kind).toBe('point');
    // Its own request, kept with the data versions and the settings of the original.
    expect(memory.state.requests.get(COPY_REQUEST)).toMatchObject({
      requestId: COPY_REQUEST,
      request: copy.request,
      versions: copy.versions,
      settings: defaultPlanningSettings,
      startAt: copy.request.when.kind === 'at' ? copy.request.when.startAt : null,
    });
  });

  it('a Guest takes one as a User does, and the same copy again changes nothing', async () => {
    const staged = stage();
    const { pageId } = await shared(staged);

    await staged.service.applyAction(OTHER, copied(pageId));
    const before = structuredClone(staged.memory.state);
    const again = await staged.service.applyAction(OTHER, copied(pageId));

    expect(again.route).toMatchObject({ routeId: COPY, savedAt: TAKEN_AT });
    expect(staged.memory.state).toEqual(before);
    expect(staged.memory.state.persons).toEqual([OTHER]);
  });

  it('is unchanged after the original is edited, renamed and deleted', async () => {
    const staged = stage();
    const { service, send } = staged;
    const { pageId } = await shared(staged);
    await send(OTHER, copied(pageId));
    const taken = await service.version(OTHER, COPY, COPY_VERSION);
    const collected = await service.collection(OTHER);

    await send(USER, created(LATER, FIRST, SAVED_AT + 2000, 1));
    await send(USER, renamed('Changed', SAVED_AT + 2100));
    await send(USER, deleted(SAVED_AT + 2200));

    expect(await service.version(OTHER, COPY, COPY_VERSION)).toEqual(taken);
    expect(await service.collection(OTHER)).toEqual(collected);
  });

  it('and the original is unchanged after the copy is renamed and deleted', async () => {
    const staged = stage();
    const { service, send } = staged;
    const { pageId, page } = await shared(staged);
    await send(OTHER, copied(pageId));

    await send(OTHER, renamed('Mine now', SAVED_AT + 3000, COPY));
    await send(OTHER, deleted(SAVED_AT + 3100, COPY));

    expect(await staged.pages.shared(pageId)).toEqual(page);
    expect((await service.collection(USER)).routes).toHaveLength(1);
  });

  it('takes a copy of a version of a Route deleted after the page was read: the copy may arrive late from a device', async () => {
    const staged = stage();
    const { pageId } = await shared(staged);
    await staged.send(USER, deleted(SAVED_AT + 10));

    expect(await staged.send(OTHER, copied(pageId))).toEqual({ applied: true });
  });

  it('refuses a page or a version that does not exist, and identifiers already taken', async () => {
    const staged = stage();
    const { service, send } = staged;
    const { pageId } = await shared(staged);
    await send(OTHER, created(FIRST, null, SAVED_AT, 0, COPY));

    const refusals = [
      copied(UNKNOWN_PAGE, FIRST, { routeId: randomUUID() }),
      copied(pageId, LATER, { routeId: randomUUID() }),
      // The recipient already has a Route of this identifier.
      copied(pageId),
      // A stored request has this identifier.
      copied(pageId, FIRST, { routeId: randomUUID(), requestId: REQUEST }),
    ];
    for (const entry of refusals) {
      expect(await send(OTHER, entry)).toEqual({
        applied: false,
        code: 'planning.route-copy-invalid',
      });
    }
    expect((await service.collection(OTHER)).routes.map((route) => route.routeId)).toEqual([COPY]);
  });
});

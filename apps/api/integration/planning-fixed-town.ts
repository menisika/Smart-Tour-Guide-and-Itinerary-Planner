import { spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Global, Module, type ModuleMetadata } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  CLIENT_VERSION_HEADER,
  type CityVersionPlace,
  type RouteRequest,
  routeRequestEndpoint,
  type RouteResponse,
  routeResponseSchema,
} from '@promenade/contracts';
import { Client } from 'pg';
import { expect } from 'vitest';

import { AppModule } from '../src/app.module.ts';
import { configureApi } from '../src/configure-api.ts';
import { applyMigrations } from '../src/migrate.ts';
import {
  CITY_BUILD_API,
  type CityBuildApi,
  PLACES_API,
  type PlacesApi,
  PlacesModule,
  POPULARITY_API,
  type PopularityApi,
  type PublishedCity,
  SEED_API,
  type SeedApi,
} from '../src/modules/places/index.ts';
import { CITY_MAP_CUTTER } from '../src/modules/places/internal/city-build/city-build.api.ts';
import { mapCutterDouble } from '../src/modules/places/internal/city-version/testing/builders-double.ts';
import { PlanningModule } from '../src/modules/planning/index.ts';
import { RouteRequestStore } from '../src/modules/planning/internal/route-request.store.ts';
import { CostlyRequestsDouble } from '../src/modules/planning/internal/testing/requests.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { ConfigModule } from '../src/platform/config/config.module.ts';
import { DatabaseModule } from '../src/platform/database/database.module.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { DomainEventsModule } from '../src/platform/events/index.ts';
import { HttpBoundaryModule } from '../src/platform/http/http.module.ts';
import { PlannerPool, PlannerPoolModule } from '../src/platform/planner-pool/index.ts';
import { COSTLY_REQUESTS, RateLimitsModule } from '../src/platform/rate-limits/index.ts';
import {
  OBJECT_STORE,
  type ObjectStore,
  ObjectStoreModule,
} from '../src/ports/object-store/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { emulatorHost, PROJECT_ID } from './identity-emulator.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * What the integration tests of the planning module share: the fixed town,
 * published in a database of the test's own — the seed, the hours, the
 * streets, the graph, the matrix and the map, built as the job `fixed-city`
 * builds them, against the Postgres and the object storage of the compose
 * environment — and the planning endpoint over it, behind the real boundary
 * of the API, with the real planner pool.
 *
 * The map is cut with the real `pmtiles` tool when the machine has it (put it
 * on the PATH or name it in `PMTILES_BIN`); otherwise a stand-in writes an
 * archive, as in `fixed-town-version.test.ts` — planning reads no map, so no
 * test of it is skipped for the tool.
 */
const fixtures = join(import.meta.dirname, '../fixtures');
const tool = process.env['PMTILES_BIN'] ?? 'pmtiles';
const toolIsThere = spawnSync(tool, ['version']).status === 0;
const storage =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;

const CLIENT = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };

/** The first day of the horizon the town is built for: a Monday. */
export const FIRST_DAY = '2030-01-07';
/** Ten in the morning of its second day, by the clocks of the town. */
export const TUESDAY_MORNING = Date.parse('2030-01-08T07:00:00Z') / 1000;

export interface RunningPlanning {
  readonly app: NestExpressApplication;
  readonly baseUrl: string;
  /** The stand-in that counts costly requests, or `null` where the real count is used. */
  readonly costly: CostlyRequestsDouble | null;
  /** Makes the next Route request fail after it was counted and stored, inside its unit of work. */
  failNextStore(): void;
}

export interface StartOptions {
  /** The planner pool in place of the API's own: a deliberately broken planner, for instance. */
  readonly pool?: PlannerPool;
  /** `stand-in` records what is asked of the count; `real` counts in the database (ADR-0028). */
  readonly count?: 'stand-in' | 'real';
  /**
   * The whole API exactly as `app.module.ts` wires it, in place of the two
   * modules: with the authentication guard, the identity module and the
   * limits of requests, and with Firebase's own SDK against the
   * Authentication emulator of the compose environment. The count is then the
   * real one.
   */
  readonly whole?: boolean;
  readonly config?: Partial<AppConfig>;
}

export interface FixedTown {
  /** The published version of the town, as planning reads it. */
  readonly town: PublishedCity;
  /** A second connection to the database of the test: it sees what was committed, and nothing else. */
  readonly database: Client;
  /** Starts the places and planning modules behind the boundary of the API. */
  start(options?: StartOptions): Promise<RunningPlanning>;
  /** Closes every API that was started, and drops the database. */
  close(): Promise<void>;
}

/** Publishes the fixed town in a database of its own. */
export async function publishFixedTown(): Promise<FixedTown> {
  const scratch: ScratchDatabase = await createScratchDatabase();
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
      fixedCitySeedDir: join(fixtures, 'small-fixed-city/seed'),
      fixedCitySources: null,
      fixedCityGathering: null,
      fixedCityDecisions: null,
      wikidataQueryEndpoint: 'https://query-next.wikidata.org/sparql',
      streetsSource: join(fixtures, 'small-fixed-city/streets/streets.osm.json'),
      mapSource: join(fixtures, 'map-archives/small-fixed-city.pmtiles'),
      mapTool: toolIsThere ? tool : null,
      sourceCacheDir: join(tmpdir(), 'promenade-sources-test'),
      duckdbExtensionDir: join(tmpdir(), 'promenade-sources-test', 'duckdb-extensions'),
      sourcesUserAgent: 'Promenade/0.0 (test)',
    },
  };
  const running: NestExpressApplication[] = [];

  const start = async (options: StartOptions = {}): Promise<RunningPlanning> => {
    const whole = options.whole === true;
    const costly = whole || options.count === 'real' ? null : new CostlyRequestsDouble();
    let failing = false;

    @Global()
    @Module({
      providers: [{ provide: COSTLY_REQUESTS, useValue: costly }],
      exports: [COSTLY_REQUESTS],
    })
    class CountOfCostlyRequests {}

    const imports: ModuleMetadata['imports'] = whole
      ? [AppModule]
      : [
          ConfigModule,
          DatabaseModule.forRoot('direct'),
          DomainEventsModule,
          ObjectStoreModule,
          HttpBoundaryModule,
          PlannerPoolModule,
          costly === null ? RateLimitsModule : CountOfCostlyRequests,
          PlacesModule,
          PlanningModule,
        ];
    const identity = whole
      ? { identity: { firebaseProjectId: PROJECT_ID, firebaseAuthEmulatorHost: emulatorHost } }
      : {};

    let building = Test.createTestingModule({ imports })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...config, ...identity, ...options.config })
      // The store itself, and after it a failure when a test asks for one: what was
      // counted and written in that unit of work must then be gone.
      .overrideProvider(RouteRequestStore)
      .useFactory({
        factory: (database: Database) => {
          const store = new RouteRequestStore(database);
          return {
            read: (requestId: string) => store.read(requestId),
            exists: (...asked: Parameters<RouteRequestStore['exists']>) => store.exists(...asked),
            insert: async (...written: Parameters<RouteRequestStore['insert']>) => {
              await store.insert(...written);
              if (!failing) return;
              failing = false;
              throw new Error('The test fails this unit of work after its last statement.');
            },
          };
        },
        inject: [Database],
      });
    if (!toolIsThere) {
      building = building.overrideProvider(CITY_MAP_CUTTER).useFactory({
        factory: (files: ObjectStore) => mapCutterDouble(files),
        inject: [OBJECT_STORE],
      });
    }
    if (options.pool !== undefined) {
      building = building.overrideProvider(PlannerPool).useValue(options.pool);
    }

    const app = (await building.compile()).createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    configureApi(app, config);
    await app.listen(0, '127.0.0.1');
    running.push(app);

    const { port } = app.getHttpServer().address() as AddressInfo;
    return {
      app,
      baseUrl: `http://127.0.0.1:${port}`,
      costly,
      failNextStore: () => {
        failing = true;
      },
    };
  };

  const builder = await start();
  const seedDir = config.cityData.fixedCitySeedDir ?? '';
  const { cityId } = await builder.app
    .get(UnitOfWork)
    .run((tx) => builder.app.get<SeedApi>(SEED_API).ensureSeedLoaded(tx, seedDir));
  // What the town's Sources are recorded to say, as `job fixed-city` composes it (S1.1-11).
  await builder.app.get<PopularityApi>(POPULARITY_API).replayCity(cityId, seedDir);
  await builder.app
    .get<CityBuildApi>(CITY_BUILD_API)
    .buildCity({ cityId, firstDay: FIRST_DAY, now: new Date(`${FIRST_DAY}T08:00:00Z`) });
  const town = await builder.app.get<PlacesApi>(PLACES_API).publishedCity(cityId, 'foot');
  if (town === null) throw new Error('The fixed town has no published version.');

  const database = new Client({ connectionString: scratch.url });
  await database.connect();

  return {
    town,
    database,
    start,
    close: async () => {
      await database.end();
      await Promise.all(running.splice(0).map((app) => app.close()));
      await scratch.drop();
    },
  };
}

/**
 * Sends a Route request: with no token, as the web build sends it for a
 * person the device does not hold yet, or with the token of a Guest.
 */
export function ask(
  running: RunningPlanning,
  request: RouteRequest,
  token?: string,
): Promise<Response> {
  const person =
    token === undefined ? {} : { [AUTHORIZATION_HEADER]: `${AUTHORIZATION_SCHEME} ${token}` };
  return fetch(`${running.baseUrl}${routeRequestEndpoint.path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...CLIENT, ...person },
    body: JSON.stringify(request),
  });
}

/** The answer of a request that was answered, held to the schema of the endpoint. */
export async function answered(response: Response): Promise<RouteResponse> {
  expect(response.status).toBe(routeRequestEndpoint.status);
  return routeResponseSchema.parse(await response.json());
}

/** The Routes of an answer that offers some. */
export function routesOf(response: RouteResponse) {
  if (response.answer.outcome !== 'options') {
    throw new Error(`The town has Routes, and the answer is "${response.answer.outcome}".`);
  }
  return response.answer.routes;
}

/** A Place of the town by what it is, never by a name: the town is data. */
export function placeThat(
  town: PublishedCity,
  is: (place: CityVersionPlace) => boolean,
): CityVersionPlace {
  const place = town.places.find(is);
  if (place === undefined) throw new Error('The fixed town has no such Place.');
  return place;
}

/** Three hours from the lodging of the town and back, on its second morning, with a neutral Profile. */
export function townRequest(town: PublishedCity, change: Partial<RouteRequest> = {}): RouteRequest {
  const lodging = placeThat(town, (place) => place.role === 'start-or-finish').location;
  const door = { kind: 'point', latitude: lodging.latitude, longitude: lodging.longitude } as const;
  return {
    cityId: town.manifest.cityId,
    travelMode: 'foot',
    members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'normal' }],
    start: door,
    finish: door,
    when: { kind: 'at', startAt: TUESDAY_MORNING },
    durationSeconds: 3 * 3600,
    goInside: true,
    unusualPercent: 50,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: 'auto',
    optionNumber: 0,
    ...change,
  };
}

/** How many rows a table holds, as a second connection sees it. */
export async function rowsIn(
  database: Client,
  table:
    | 'planning.route_request'
    | 'planning.offered_route'
    | 'identity.person'
    | 'platform.costly_request_count',
): Promise<number> {
  // The names are written here, in the tests: nothing of a request reaches the statement.
  const { rows } = await database.query<{ rows: string }>(`select count(*) as rows from ${table}`);
  return Number(rows[0]?.rows);
}

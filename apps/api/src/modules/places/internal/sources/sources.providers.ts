import type { Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import { SEED_API, type SeedApi } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import {
  STREET_EXTRACT_SOURCE,
  type StreetExtractSource,
} from '../city-build/graph/street-extract.ts';
import { CITY_BUILD_API, type CityBuildApi } from '../city-version/city-build.ts';
import { POPULARITY_API, type PopularityApi } from '../popularity/popularity.api.ts';
import { CITY_FROM_EXTRACT, CityFromExtract } from './city-from-extract.ts';
import { CityFiles } from './city-files.ts';
import type { ExtractDatabaseSettings } from './extract-database.ts';
import { ExtractStreets } from './extract-streets.ts';
import { FIXED_TOWN_SOURCES, FixedTownSources } from './fixed-town-sources.ts';
import {
  SNAPSHOT_RETENTION,
  type SnapshotRetention,
  SqlSnapshotRetention,
} from './snapshot-retention.ts';
import { SnapshotCache } from './snapshot-cache.ts';
import {
  defaultSourceClientSettings,
  SOURCE_CLIENT,
  SourceClient,
  type SourceFetch,
} from './source-client.ts';
import { SOURCE_LEDGER, type SourceLedger } from './source-ledger.ts';
import { RecordedSourceAnswers } from './source-recordings.ts';
import { SOURCE_RUNS, SourceRuns } from './source-runs.ts';
import { SOURCE_SNAPSHOTS, type SourceSnapshots } from './source-snapshots.ts';
import { type HttpGet, SourceSnapshotsStore } from './source-snapshots-store.ts';
import { SqlSourceLedger } from './sql-source-ledger.ts';
import {
  WIKIDATA_SOURCE_INTERFACES,
  type WikidataInterfaces,
  wikidataInterfacesOf,
} from './wikidata/wikidata-connector.ts';

/** The network the Sources are asked through: the `fetch` of the platform; a test binds a double. */
export const SOURCES_FETCH = Symbol('SourcesFetch');
/** How the snapshots reach a Source: through the client of every Source. */
export const SOURCES_HTTP_GET = Symbol('SourcesHttpGet');
/** The cache of snapshots on this machine. */
export const SNAPSHOT_CACHE = Symbol('SnapshotCache');
/** Where DuckDB finds its extension and spills, made at its first use. */
export const EXTRACT_DATABASE_SETTINGS = Symbol('ExtractDatabaseSettings');
/** Where the files of the cities are read. */
export const CITY_FILES = Symbol('CityFiles');

type ExtractDatabaseOf = () => Promise<ExtractDatabaseSettings>;

/**
 * The streets of a city from the extract it records (ADR-0031, point 16),
 * and from the source the configuration names for a city that records none —
 * the fixed town. For `places.module.ts` to bind in place of its own binding
 * of `STREET_EXTRACT_SOURCE`, with that binding as the fallback.
 */
export function extractStreetsProvider(
  fallbackOf: (config: AppConfig) => StreetExtractSource,
): Provider {
  return {
    provide: STREET_EXTRACT_SOURCE,
    inject: [APP_CONFIG, SOURCE_SNAPSHOTS, EXTRACT_DATABASE_SETTINGS],
    useFactory: (config: AppConfig, snapshots: SourceSnapshots, database: ExtractDatabaseOf) =>
      new ExtractStreets(snapshots, fallbackOf(config), database),
  };
}

/**
 * What the snapshots of Sources and the city from its extract add to the
 * places module, for `places.module.ts` to spread into its providers
 * (S1.1-10). The database, the unit of work and the configuration are global;
 * the object store is imported by the module; `SEED_API`, `CITY_BUILD_API`
 * and `POPULARITY_API` are bound by the module's other parts.
 */
export const sourcesProviders: Provider[] = [
  {
    provide: SOURCES_FETCH,
    useValue: ((url, init) => fetch(url, init)) satisfies SourceFetch,
  },
  {
    provide: SOURCE_CLIENT,
    inject: [SOURCES_FETCH, APP_CONFIG],
    useFactory: (http: SourceFetch, config: AppConfig) =>
      new SourceClient(http, {
        ...defaultSourceClientSettings,
        userAgent: config.cityData.sourcesUserAgent,
      }),
  },
  {
    provide: SOURCES_HTTP_GET,
    inject: [SOURCE_CLIENT],
    useFactory: (client: SourceClient): HttpGet => httpGetOf(client),
  },
  {
    provide: SOURCE_LEDGER,
    inject: [Database],
    useFactory: (database: Database): SourceLedger => new SqlSourceLedger(database),
  },
  {
    provide: SNAPSHOT_RETENTION,
    inject: [Database, OBJECT_STORE],
    useFactory: (database: Database, objects: ObjectStore): SnapshotRetention =>
      new SqlSnapshotRetention(database, objects),
  },
  {
    provide: SOURCE_RUNS,
    inject: [SOURCE_SNAPSHOTS, SOURCE_LEDGER, SOURCE_CLIENT, SNAPSHOT_RETENTION],
    useFactory: (
      snapshots: SourceSnapshots,
      ledger: SourceLedger,
      client: SourceClient,
      retention: SnapshotRetention,
    ) =>
      new SourceRuns({
        snapshots,
        ledger,
        retention,
        tally: (sourceId) => client.tally(sourceId),
      }),
  },
  {
    provide: SNAPSHOT_CACHE,
    inject: [APP_CONFIG],
    useFactory: (config: AppConfig) => new SnapshotCache(config.cityData.sourceCacheDir),
  },
  {
    provide: SOURCE_SNAPSHOTS,
    inject: [Database, OBJECT_STORE, SNAPSHOT_CACHE, APP_CONFIG, SOURCES_HTTP_GET],
    useFactory: (
      database: Database,
      objects: ObjectStore,
      cache: SnapshotCache,
      config: AppConfig,
      get: HttpGet,
    ): SourceSnapshots =>
      new SourceSnapshotsStore(
        database,
        objects,
        cache,
        { userAgent: config.cityData.sourcesUserAgent },
        get,
      ),
  },
  {
    provide: EXTRACT_DATABASE_SETTINGS,
    inject: [APP_CONFIG, SNAPSHOT_CACHE],
    useFactory:
      (config: AppConfig, cache: SnapshotCache): ExtractDatabaseOf =>
      async () => ({
        extensionDir: config.cityData.duckdbExtensionDir,
        scratchDir: await cache.scratchDir(),
      }),
  },
  {
    // Where Wikidata is asked, for the gathering of S1.3-04: its query service from the configuration.
    provide: WIKIDATA_SOURCE_INTERFACES,
    inject: [APP_CONFIG],
    useFactory: (config: AppConfig): WikidataInterfaces =>
      wikidataInterfacesOf(config.cityData.wikidataQueryEndpoint),
  },
  { provide: CITY_FILES, useValue: new CityFiles() },
  {
    provide: FIXED_TOWN_SOURCES,
    inject: [
      APP_CONFIG,
      CITY_FILES,
      Database,
      OBJECT_STORE,
      SNAPSHOT_CACHE,
      SOURCE_LEDGER,
      SNAPSHOT_RETENTION,
      EXTRACT_DATABASE_SETTINGS,
    ],
    useFactory: (
      config: AppConfig,
      cityFiles: CityFiles,
      database: Database,
      objects: ObjectStore,
      cache: SnapshotCache,
      ledger: SourceLedger,
      retention: SnapshotRetention,
      extractDatabase: ExtractDatabaseOf,
    ) =>
      new FixedTownSources({
        cityFile: () =>
          cityFiles.readAt(requiredOf(config.cityData.fixedCityFile, 'FIXED_CITY_FILE')),
        // The town's Sources are their doubles: a client of the recorded answers, never the network.
        runs: async () => {
          const answers = await RecordedSourceAnswers.read(
            requiredOf(config.cityData.fixedCitySources, 'FIXED_CITY_SOURCES'),
          );
          const client = new SourceClient(answers.fetch, {
            ...defaultSourceClientSettings,
            userAgent: config.cityData.sourcesUserAgent,
          });
          const snapshots = new SourceSnapshotsStore(
            database,
            objects,
            cache,
            { userAgent: config.cityData.sourcesUserAgent },
            httpGetOf(client),
          );
          return {
            snapshots,
            runs: new SourceRuns({
              snapshots,
              ledger,
              retention,
              tally: (sourceId) => client.tally(sourceId),
            }),
          };
        },
        extractDatabase,
        base: new PlacesBase(database),
      }),
  },
  {
    provide: CITY_FROM_EXTRACT,
    inject: [
      CITY_FILES,
      SOURCE_SNAPSHOTS,
      EXTRACT_DATABASE_SETTINGS,
      UnitOfWork,
      SEED_API,
      POPULARITY_API,
      CITY_BUILD_API,
    ],
    useFactory: (
      cityFiles: CityFiles,
      snapshots: SourceSnapshots,
      extractDatabase: ExtractDatabaseOf,
      unitOfWork: UnitOfWork,
      seed: SeedApi,
      popularity: PopularityApi,
      build: CityBuildApi,
    ) =>
      new CityFromExtract({
        cityFiles,
        snapshots,
        extractDatabase,
        unitOfWork,
        seed,
        popularity,
        build,
      }),
  },
];

/** What of these the module offers to code outside it: the runs the jobs `city-from-extract` and `fixed-city` start. */
export const sourcesExports = [CITY_FROM_EXTRACT, FIXED_TOWN_SOURCES];

/**
 * The fetch of the snapshots, through the client of every Source: an answer
 * must begin within the client's time, and a file then takes as long as it takes.
 */
function httpGetOf(client: SourceClient): HttpGet {
  return (address, init) =>
    client.send(init.sourceId, address, {
      headers: init.headers,
      ...(init.signal === undefined ? {} : { signal: init.signal }),
    });
}

/** The fixed town's Sources were asked for, and the configuration does not name a file they need. */
export class FixedTownSourcesNotConfiguredError extends Error {
  constructor(variable: string) {
    super(
      `${variable} is not set: the job fixed-city reads the Sources of the fixed town from it.`,
    );
    this.name = 'FixedTownSourcesNotConfiguredError';
  }
}

function requiredOf(value: string | null, variable: string): string {
  if (value === null) throw new FixedTownSourcesNotConfiguredError(variable);
  return value;
}

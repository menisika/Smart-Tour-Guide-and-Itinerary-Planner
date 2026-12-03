import type { Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import { SEED_API, type SeedApi } from '../../places.api.ts';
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
import { SnapshotCache } from './snapshot-cache.ts';
import { SOURCE_SNAPSHOTS, type SourceSnapshots } from './source-snapshots.ts';
import { type HttpGet, SourceSnapshotsStore } from './source-snapshots-store.ts';

/** How the snapshots reach a Source: the `fetch` of the platform; a test binds a double. */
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
    provide: SOURCES_HTTP_GET,
    useValue: ((address, init) => fetch(address, init)) satisfies HttpGet,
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
  { provide: CITY_FILES, useValue: new CityFiles() },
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

/** What of these the module offers to code outside it: the run the job `city-from-extract` starts. */
export const sourcesExports = [CITY_FROM_EXTRACT];

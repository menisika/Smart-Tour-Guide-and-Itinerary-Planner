import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE } from '../../../../ports/object-store/index.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { KEY_PLACES_API, SEED_API } from '../../places.api.ts';
import {
  STREET_EXTRACT_SOURCE,
  type StreetExtractSource,
} from '../city-build/graph/street-extract.ts';
import { CITY_BUILD_API } from '../city-version/city-build.ts';
import { POPULARITY_API } from '../popularity/popularity.api.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import { CITY_FROM_EXTRACT, CityFromExtract } from './city-from-extract.ts';
import type { ExtractDatabaseSettings } from './extract-database.ts';
import { ExtractStreets } from './extract-streets.ts';
import { SOURCE_CLIENT, SourceClient } from './source-client.ts';
import { SOURCE_LEDGER } from './source-ledger.ts';
import { SOURCE_RUNS, SourceRuns } from './source-runs.ts';
import { SOURCE_SNAPSHOTS } from './source-snapshots.ts';
import { SqlSourceLedger } from './sql-source-ledger.ts';
import { WIKIDATA_INTERFACES, WIKIDATA_SOURCE_INTERFACES } from './wikidata/wikidata-connector.ts';
import { SourceSnapshotsStore } from './source-snapshots-store.ts';
import {
  EXTRACT_DATABASE_SETTINGS,
  extractStreetsProvider,
  sourcesExports,
  sourcesProviders,
} from './sources.providers.ts';

/**
 * The snapshots of Sources, the client, the ledger and the runs of every
 * Source, and the city from its extract as the places module binds them: the framework finds everything each part asks for, and
 * the parts are built from the configuration. Nothing is asked of the
 * database or of the network.
 */
describe('the bindings of the snapshots of Sources', () => {
  it('give the run of a city, the snapshots and the streets everything they ask for', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'promenade-sources-'));
    const config = {
      cityData: {
        sourceCacheDir: cacheDir,
        duckdbExtensionDir: join(cacheDir, 'extensions'),
        sourcesUserAgent: 'promenade-tests/1',
        fixedCitySources: null,
        fixedCityGathering: null,
        fixedCityDecisions: null,
        wikidataQueryEndpoint: 'https://query.example.test/sparql',
      },
    } as AppConfig;
    const fallback: StreetExtractSource = {
      streetsOf: () => Promise.resolve({ nodes: [], ways: [] }),
      identityOf: () => Promise.resolve('no streets'),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        // Global in the application: the configuration, the database and the object store.
        { provide: APP_CONFIG, useValue: config },
        { provide: Database, useValue: {} },
        { provide: UnitOfWork, useValue: {} },
        { provide: OBJECT_STORE, useValue: new InMemoryObjectStore() },
        // Bound by the other parts of the module.
        { provide: SEED_API, useValue: {} },
        { provide: CITY_BUILD_API, useValue: {} },
        { provide: POPULARITY_API, useValue: new FixedPopularity() },
        { provide: KEY_PLACES_API, useValue: {} },
        ...sourcesProviders,
        extractStreetsProvider(() => fallback),
      ],
    }).compile();

    expect(moduleRef.get(SOURCE_SNAPSHOTS)).toBeInstanceOf(SourceSnapshotsStore);
    expect(moduleRef.get(STREET_EXTRACT_SOURCE)).toBeInstanceOf(ExtractStreets);
    expect(sourcesExports).toEqual([CITY_FROM_EXTRACT]);
    expect(moduleRef.get(SOURCE_CLIENT)).toBeInstanceOf(SourceClient);
    expect(moduleRef.get<SourceClient>(SOURCE_CLIENT).settings.userAgent).toBe('promenade-tests/1');
    expect(moduleRef.get(SOURCE_LEDGER)).toBeInstanceOf(SqlSourceLedger);
    expect(moduleRef.get(SOURCE_RUNS)).toBeInstanceOf(SourceRuns);
    // The query service of Wikidata is where the configuration says, the rest as the default.
    expect(moduleRef.get(WIKIDATA_SOURCE_INTERFACES)).toEqual({
      entityHost: WIKIDATA_INTERFACES.entityHost,
      queryService: {
        ...WIKIDATA_INTERFACES.queryService,
        endpoint: 'https://query.example.test/sparql',
      },
    });
    expect(moduleRef.get(CITY_FROM_EXTRACT)).toBeInstanceOf(CityFromExtract);

    const settings =
      await moduleRef.get<() => Promise<ExtractDatabaseSettings>>(EXTRACT_DATABASE_SETTINGS)();
    expect(settings).toEqual({
      extensionDir: join(cacheDir, 'extensions'),
      scratchDir: join(cacheDir, 'duckdb'),
    });

    await moduleRef.close();
  });
});

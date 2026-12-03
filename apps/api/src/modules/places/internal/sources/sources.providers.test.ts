import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE } from '../../../../ports/object-store/index.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { SEED_API } from '../../places.api.ts';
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
import { SOURCE_SNAPSHOTS } from './source-snapshots.ts';
import { SourceSnapshotsStore } from './source-snapshots-store.ts';
import {
  EXTRACT_DATABASE_SETTINGS,
  extractStreetsProvider,
  sourcesExports,
  sourcesProviders,
} from './sources.providers.ts';

/**
 * The snapshots of Sources and the city from its extract as the places
 * module binds them: the framework finds everything each part asks for, and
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
      },
    } as AppConfig;
    const fallback: StreetExtractSource = {
      streetsOf: () => Promise.resolve({ nodes: [], ways: [] }),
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
        ...sourcesProviders,
        extractStreetsProvider(() => fallback),
      ],
    }).compile();

    expect(moduleRef.get(SOURCE_SNAPSHOTS)).toBeInstanceOf(SourceSnapshotsStore);
    expect(moduleRef.get(STREET_EXTRACT_SOURCE)).toBeInstanceOf(ExtractStreets);
    expect(sourcesExports).toEqual([CITY_FROM_EXTRACT]);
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

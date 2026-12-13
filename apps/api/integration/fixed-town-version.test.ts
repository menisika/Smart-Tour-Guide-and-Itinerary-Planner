import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PathSearch, readGraph, readMatrix, storedSeconds } from '@promenade/routing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import {
  CITY_BUILD_API,
  type CityBuildApi,
  PLACES_API,
  type PlacesApi,
  PlacesModule,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
  POPULARITY_API,
  type PopularityApi,
  type PublishedCity,
  SEED_API,
  type SeedApi,
} from '../src/modules/places/index.ts';
import { CITY_MAP_CUTTER } from '../src/modules/places/internal/city-build/city-build.api.ts';
import { mapCutterDouble } from '../src/modules/places/internal/city-version/testing/builders-double.ts';
import {
  townGatheringFile,
  townRecordings,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { ConfigModule } from '../src/platform/config/config.module.ts';
import { DatabaseModule } from '../src/platform/database/database.module.ts';
import { UnitOfWork } from '../src/platform/database/index.ts';
import {
  OBJECT_STORE,
  type ObjectStore,
  ObjectStoreModule,
} from '../src/ports/object-store/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The city version of the fixed town, built by the module as the job
 * `fixed-city` builds it — the seed, the hours, the streets, the graph, the
 * matrix and the map — against the Postgres and the object storage of the
 * compose environment, and read back as planning will read it. This is the
 * second "Done when" of S1.1-06.
 *
 * The map is cut with the real `pmtiles` tool when the machine has it (put it
 * on the PATH or name it in `PMTILES_BIN`); otherwise a stand-in writes an
 * archive, and the cut itself is proven inside the image by the job.
 */
const fixtures = join(import.meta.dirname, '../fixtures');
const tool = process.env['PMTILES_BIN'] ?? 'pmtiles';
const toolIsThere = spawnSync(tool, ['version']).status === 0;
const storage =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;

describe('the city version of the fixed town, built against the compose environment', () => {
  let scratch: ScratchDatabase;
  let app: INestApplicationContext;
  let town: PublishedCity;
  let versionId: string;

  beforeAll(async () => {
    scratch = await createScratchDatabase();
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
        fixedCitySources: townRecordings,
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

    const building = Test.createTestingModule({
      imports: [ConfigModule, DatabaseModule.forRoot('direct'), ObjectStoreModule, PlacesModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config);
    if (!toolIsThere) {
      building.overrideProvider(CITY_MAP_CUTTER).useFactory({
        factory: (files: ObjectStore) => mapCutterDouble(files),
        inject: [OBJECT_STORE],
      });
    }
    app = await building.compile();

    const seed = app.get<SeedApi>(SEED_API);
    const seedDir = config.cityData.fixedCitySeedDir ?? '';
    const { cityId } = await app.get(UnitOfWork).run((tx) => seed.ensureSeedLoaded(tx, seedDir));
    // What the town's Sources are recorded to say, as `job fixed-city` composes it (S1.1-11).
    await app.get<PopularityApi>(POPULARITY_API).replayCity(cityId, seedDir);
    const report = await app
      .get<CityBuildApi>(CITY_BUILD_API)
      .buildCity({ cityId, firstDay: '2030-01-07', now: new Date('2030-01-07T08:00:00Z') });
    versionId = report.manifest.versionId;

    const published = await app.get<PlacesApi>(PLACES_API).publishedCity(cityId, 'foot');
    if (published === null) throw new Error('The fixed town has no published version.');
    town = published;
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await scratch.drop();
  });

  it('publishes a version that planning can read: the manifest, the Places and the network', () => {
    expect(town.manifest.versionId).toBe(versionId);
    expect(town.places).toHaveLength(town.manifest.placeCount);
    expect(town.places.length).toBeGreaterThan(20);
  });

  it('has a graph that connects every Place of the town', () => {
    const graph = readGraph(town.graph, 'foot');
    const matrix = readMatrix(town.matrix, 'foot');
    const search = new PathSearch(graph);
    const first = matrix.placeNode[0];
    if (first === undefined) throw new Error('The matrix holds no Place.');

    search.run(first, { avoidStairs: false, cutOffSeconds: null, until: null });

    const apart = [...matrix.placeNode].filter((node) => search.secondsTo(node) === null);
    expect(apart).toEqual([]);
  });

  it('has a matrix that answers every pair of Places within the cut-off', () => {
    const matrix = readMatrix(town.matrix, 'foot');
    const unanswered: string[] = [];

    for (let from = 0; from < matrix.placeCount; from += 1) {
      for (let to = 0; to < matrix.placeCount; to += 1) {
        if (storedSeconds(matrix, from, to, false) === null) {
          unanswered.push(`${String(from)} → ${String(to)}`);
        }
      }
    }

    expect(matrix.placeCount).toBe(town.places.length);
    expect(unanswered).toEqual([]);
  });

  it('has a map that anyone reads by range requests from the public bucket', async () => {
    const { archive } = town.manifest.map;
    expect(archive.bucket).toBe('public');

    const response = await fetch(`${storage}/promenade-public/${archive.key}`, {
      headers: { range: 'bytes=0-6' },
    });

    expect(response.status).toBe(206);
    if (toolIsThere) expect(await response.text()).toBe('PMTiles');
  });

  it('gives the same version when the same inputs are built again', async () => {
    const again = await app.get<CityBuildApi>(CITY_BUILD_API).buildCity({
      cityId: town.manifest.cityId,
      firstDay: '2030-01-07',
      now: new Date('2030-01-09T20:00:00Z'),
    });

    expect(again.manifest.versionId).toBe(versionId);
    expect(again.outcome).toBe('already-published');
  });

  it('is the town of the fixture, every Place of it with a name', () => {
    const cities = JSON.parse(
      readFileSync(join(fixtures, 'small-fixed-city/seed/cities.json'), 'utf8'),
    ) as { cityId: string }[];

    expect(town.manifest.cityId).toBe(cities[0]?.cityId);
    expect(town.places.every((place) => place.names.length > 0)).toBe(true);
  });

  it('builds the same graph and matrix from the snapshot of the map Source as from the fixture extract (S1.3-03)', async () => {
    const cityId = town.manifest.cityId;
    // The version above read the streets of the fixture extract: the town recorded no extract.
    expect(town.manifest.inputs).toEqual([]);
    const [before] = town.manifest.networks;

    // The Sources of the town, from their doubles, as `job fixed-city` gathers them (S1.3-04).
    const gathered = await app.get<PlacesGatheringApi>(PLACES_GATHERING_API).gather({
      gatheringFile: townGatheringFile,
      recordings: townRecordings,
      referrers: { referredPlaces: () => Promise.resolve(new Set()) },
    });
    const [line] = gathered.lines;
    expect(line).toMatchObject({
      sourceId: 'invented-extracts',
      state: 'succeeded',
      licence: { name: 'ODbL-1.0', class: 'open' },
    });
    expect(line?.fullCopies).toEqual([gathered.extractSnapshotId]);

    const rebuilt = await app.get<CityBuildApi>(CITY_BUILD_API).buildCity({
      cityId,
      firstDay: '2030-01-07',
      now: new Date('2030-01-07T08:00:00Z'),
    });
    expect(rebuilt.manifest.inputs.map((one) => [one.role, one.snapshotId])).toEqual([
      ['extract', gathered.extractSnapshotId],
    ]);
    // The base was loaded from the seed: the gathering adopted it, and made nothing anew.
    expect(gathered).toMatchObject({ applied: true, created: 0 });
    const [after] = rebuilt.manifest.networks;
    // The same bytes: the blobs are named by the hash of their content.
    expect(after?.graph.sha256).toBe(before?.graph.sha256);
    expect(after?.matrix.sha256).toBe(before?.matrix.sha256);
    expect(after?.nodes.sha256).toBe(before?.nodes.sha256);
    expect(rebuilt.manifest.versionId).not.toBe(versionId);
  });
});

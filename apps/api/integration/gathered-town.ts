import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { applyMigrations } from '../src/migrate.ts';
import {
  CITY_BUILD_API,
  type CityBuildApi,
  type GatheringReport,
  HOURS_API,
  type HoursApi,
  PLACE_CHANGES_API,
  type PlaceChangesApi,
  type PlaceReferrers,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
  PlacesModule,
  POPULARITY_API,
  type PopularityApi,
  SEED_API,
  type SeedApi,
  TERRITORIES_API,
  type TerritoriesApi,
} from '../src/modules/places/index.ts';
import { PlacesBase } from '../src/modules/places/internal/base/places-base.ts';
import { CITY_MAP_CUTTER } from '../src/modules/places/internal/city-build/city-build.api.ts';
import { mapCutterDouble } from '../src/modules/places/internal/city-version/testing/builders-double.ts';
import {
  townDecisionsFile,
  townElements,
  townExtract,
  townGatheringFile,
  townRecordings,
  townSeedDir,
  townSourcesDir,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import type { OsmJsonElement } from '../src/modules/places/internal/sources/testing/osm-pbf-writer.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { ConfigModule } from '../src/platform/config/config.module.ts';
import { DatabaseModule } from '../src/platform/database/database.module.ts';
import { Database, sql, UnitOfWork } from '../src/platform/database/index.ts';
import {
  OBJECT_STORE,
  type ObjectStore,
  ObjectStoreModule,
} from '../src/ports/object-store/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { duckdbExtensionDir } from './test-caches.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The places module over a database of the test's own and the object store
 * of the compose environment, for the gathering of the fixed town from its
 * Source doubles (S1.3-04): the recorded answers of
 * `fixtures/small-fixed-city/sources`, so that no request leaves the machine.
 */
const fixtures = join(import.meta.dirname, '../fixtures');
const tool = process.env['PMTILES_BIN'] ?? 'pmtiles';
const toolIsThere = spawnSync(tool, ['version']).status === 0;
const storage =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;

/** Nothing outside the module refers to a Place. */
export const NO_REFERRERS: PlaceReferrers = { referredPlaces: () => Promise.resolve(new Set()) };

export interface TownBase {
  readonly scratch: ScratchDatabase;
  readonly app: INestApplicationContext;
  readonly config: AppConfig;
  readonly database: Database;
  readonly base: PlacesBase;
  readonly gathering: PlacesGatheringApi;
  readonly changes: PlaceChangesApi;
  /** Loads the town's regions, calendar, city and areas: the frame its Places are gathered into. */
  loadFrame(): Promise<string>;
  /** Loads the whole seed of the town, Places included, as the base held it before S1.3-04. */
  loadSeed(): Promise<{
    readonly cityId: string;
    readonly placeIds: Readonly<Record<string, string>>;
  }>;
  /** Gathers the town from the answers of an index, the town's own by default. */
  gather(options?: {
    readonly gatheringFile?: string;
    readonly recordings?: string;
    readonly referrers?: PlaceReferrers;
  }): Promise<GatheringReport>;
  /** Writes the decisions of the town's Curator. */
  decide(): ReturnType<PlacesGatheringApi['applyCuratorDecisions']>;
  /** Builds and publishes the town's version on a fixed day; answers its identifier. */
  build(cityId: string): Promise<string>;
  /** Gives every Place of the city its parent, as a build does first. */
  assignParents(cityId: string): Promise<number>;
  close(): Promise<void>;
}

/** A base of its own, empty, migrated, with the places module over it. */
export async function townBase(): Promise<TownBase> {
  const scratch = await createScratchDatabase();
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
      fixedCitySeedDir: townSeedDir,
      fixedCitySources: townRecordings,
      fixedCityGathering: townGatheringFile,
      fixedCityDecisions: townDecisionsFile,
      wikidataQueryEndpoint: 'https://query-next.wikidata.org/sparql',
      streetsSource: join(fixtures, 'small-fixed-city/streets/streets.osm.json'),
      mapSource: join(fixtures, 'map-archives/small-fixed-city.pmtiles'),
      mapTool: toolIsThere ? tool : null,
      sourceCacheDir: join(tmpdir(), 'promenade-sources-test'),
      duckdbExtensionDir,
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
  const app = await building.compile();
  const unitOfWork = app.get(UnitOfWork);
  const seed = app.get<SeedApi>(SEED_API);
  const gathering = app.get<PlacesGatheringApi>(PLACES_GATHERING_API);

  return {
    scratch,
    app,
    config,
    database: app.get(Database),
    base: app.get(PlacesBase),
    gathering,
    changes: app.get<PlaceChangesApi>(PLACE_CHANGES_API),
    loadFrame: async () =>
      (await unitOfWork.run((tx) => seed.ensureFrameLoaded(tx, townSeedDir))).cityId,
    loadSeed: async () => {
      const summary = await unitOfWork.run((tx) => seed.loadSeed(tx, townSeedDir));
      return { cityId: summary.cityId, placeIds: summary.placeIds };
    },
    gather: (options = {}) =>
      gathering.gather({
        gatheringFile: options.gatheringFile ?? townGatheringFile,
        recordings: options.recordings ?? townRecordings,
        referrers: options.referrers ?? NO_REFERRERS,
      }),
    decide: () => gathering.applyCuratorDecisions(townDecisionsFile),
    build: async (cityId) => {
      await app.get<PopularityApi>(POPULARITY_API).replayCity(cityId, townSeedDir);
      const report = await app
        .get<CityBuildApi>(CITY_BUILD_API)
        .buildCity({ cityId, firstDay: '2030-01-07', now: new Date('2030-01-07T08:00:00Z') });
      return report.manifest.versionId;
    },
    assignParents: (cityId) =>
      unitOfWork.run((tx) => app.get<TerritoriesApi>(TERRITORIES_API).assignParents(tx, cityId)),
    close: async () => {
      await app.close();
      await scratch.drop();
    },
  };
}

/** The hours the base resolves for every Place of the city over the version's horizon, by local name. */
export async function hoursByLocalName(
  town: TownBase,
  cityId: string,
): Promise<ReadonlyMap<string, unknown>> {
  const hours = await town.app
    .get<HoursApi>(HOURS_API)
    .resolveHoursOfCity(cityId, { firstDay: '2030-01-07', days: 14 });
  const places = await town.base.placesOfCity(cityId);
  const nameOf = new Map(
    places.map((place) => [place.placeId, place.names.find((name) => name.local)?.name ?? '']),
  );
  return new Map(
    hours.map((one) => [
      nameOf.get(one.placeId) ?? '',
      { confidence: one.confidence, intervals: one.intervals },
    ]),
  );
}

/** An item of Wikidata near the town, as a test adds it to the answers of the query service and of `wbgetentities`. */
export interface WikidataItem {
  readonly id: string;
  readonly revision: number;
  readonly latitude: number;
  readonly longitude: number;
  readonly labels: Readonly<Record<string, string>>;
  readonly classes: readonly string[];
  /** The day it was dissolved or demolished (`P576`), as Wikidata writes a time. */
  readonly dissolved?: string;
}

async function addItems(dir: string, items: readonly WikidataItem[]): Promise<void> {
  const query = JSON.parse(await readFile(join(dir, 'query.json'), 'utf8')) as {
    results: { bindings: unknown[] };
  };
  const entities = JSON.parse(await readFile(join(dir, 'entities.json'), 'utf8')) as {
    entities: Record<string, unknown>;
  };
  const decimal = 'http://www.w3.org/2001/XMLSchema#decimal';
  const item = (property: string, id: string) => ({
    mainsnak: {
      snaktype: 'value',
      property,
      datavalue: { value: { 'entity-type': 'item', id }, type: 'wikibase-entityid' },
    },
    type: 'statement',
    rank: 'normal',
  });
  for (const one of items) {
    query.results.bindings.push({
      item: { type: 'uri', value: `http://www.wikidata.org/entity/${one.id}` },
      lat: { datatype: decimal, type: 'literal', value: String(one.latitude) },
      lon: { datatype: decimal, type: 'literal', value: String(one.longitude) },
      rev: {
        datatype: 'http://www.w3.org/2001/XMLSchema#int',
        type: 'literal',
        value: String(one.revision),
      },
    });
    entities.entities[one.id] = {
      type: 'item',
      id: one.id,
      lastrevid: one.revision,
      labels: Object.fromEntries(
        Object.entries(one.labels).map(([language, value]) => [language, { language, value }]),
      ),
      claims: {
        P625: [
          {
            mainsnak: {
              snaktype: 'value',
              property: 'P625',
              datavalue: {
                value: {
                  latitude: one.latitude,
                  longitude: one.longitude,
                  altitude: null,
                  precision: 0.0001,
                  globe: 'http://www.wikidata.org/entity/Q2',
                },
                type: 'globecoordinate',
              },
            },
            type: 'statement',
            rank: 'normal',
          },
        ],
        P31: one.classes.map((id) => item('P31', id)),
        ...(one.dissolved === undefined
          ? {}
          : {
              P576: [
                {
                  mainsnak: {
                    snaktype: 'value',
                    property: 'P576',
                    datavalue: {
                      value: {
                        time: one.dissolved,
                        timezone: 0,
                        before: 0,
                        after: 0,
                        precision: 11,
                        calendarmodel: 'http://www.wikidata.org/entity/Q1985727',
                      },
                      type: 'time',
                    },
                  },
                  type: 'statement',
                  rank: 'normal',
                },
              ],
            }),
      },
      sitelinks: {},
    };
  }
  await writeFile(join(dir, 'query.json'), JSON.stringify(query));
  await writeFile(join(dir, 'entities.json'), JSON.stringify(entities));
}

/**
 * The town's Sources as a later extract gives them: its elements changed,
 * served at the address of an extract of another day, with its Wikidata —
 * or without it, so that the double of Wikidata answers nothing.
 */
export async function townVariant(options: {
  readonly day: string;
  readonly change?: (elements: OsmJsonElement[]) => OsmJsonElement[];
  readonly wikidata?: 'answers' | 'fails';
  /** Leave the extract out of the answers, so that the double of the map answers nothing. */
  readonly mapFails?: boolean;
  /** Items Wikidata gives besides the town's own, each with what it says of its closing. */
  readonly items?: readonly WikidataItem[];
}): Promise<{ readonly gatheringFile: string; readonly recordings: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'promenade-town-variant-'));
  const gathering = JSON.parse(await readFile(townGatheringFile, 'utf8')) as {
    extract: Record<string, string>;
    names: { transliteration: string[] };
  };
  // The extract of another day, at the address the Source would give it: the date in its name moved.
  const address = (gathering.extract['address'] ?? '').replace(
    /\d{6}(\.osm\.pbf)$/,
    `${options.day.replaceAll('-', '').slice(2)}$1`,
  );
  await writeFile(
    join(dir, 'town.osm.pbf'),
    townExtract((options.change ?? ((same) => same))(townElements())),
  );
  await mkdir(join(dir, 'wikidata'));
  for (const file of ['query.json', 'entities.json']) {
    await copyFile(join(townSourcesDir, 'wikidata', file), join(dir, 'wikidata', file));
  }
  if (options.items !== undefined && options.items.length > 0) {
    await addItems(join(dir, 'wikidata'), options.items);
  }
  const town = JSON.parse(await readFile(townRecordings, 'utf8')) as {
    answers: { endpoint?: string; file?: string }[];
  };
  const answers = [
    ...(options.mapFails === true
      ? []
      : [
          { address, file: 'town.osm.pbf', mediaType: 'application/x-protobuf' },
          { address: `${address}.md5`, md5Of: 'town.osm.pbf' },
        ]),
    ...(options.wikidata === 'fails'
      ? []
      : // Wikidata's own answers: the gathering reads no photograph of Commons.
        town.answers.filter(
          (one) => one.endpoint !== undefined && one.file?.startsWith('wikidata/') === true,
        )),
  ];
  await writeFile(join(dir, 'recordings.json'), JSON.stringify({ answers }));
  gathering.extract = {
    ...gathering.extract,
    address,
    checksumAddress: `${address}.md5`,
    upstreamDate: options.day,
  };
  gathering.names.transliteration = gathering.names.transliteration.map((path) =>
    resolve(townSourcesDir, path),
  );
  await writeFile(join(dir, 'gathering.json'), JSON.stringify(gathering));
  return { gatheringFile: join(dir, 'gathering.json'), recordings: join(dir, 'recordings.json') };
}

/** How many rows each table of the base holds: what "nothing changed" is checked by. */
export async function rowsOfBase(town: TownBase): Promise<Readonly<Record<string, number>>> {
  const found = await town.database.query<Record<string, number>>(sql`
    select (select count(*)::integer from places.place) as place,
           (select count(*)::integer from places.place_name) as place_name,
           (select count(*)::integer from places.place_access_rules) as place_access_rules,
           (select count(*)::integer from places.place_theme_score) as place_theme_score,
           (select count(*)::integer from places.place_parking) as place_parking,
           (select count(*)::integer from places.entrance) as entrance,
           (select count(*)::integer from places.change_record) as change_record,
           (select count(*)::integer from places.source_link) as source_link,
           (select count(*)::integer from places.doubtful_match) as doubtful_match,
           (select count(*)::integer from places.source_link where gone_since is not null) as gone
  `);
  return found.rows[0] ?? {};
}

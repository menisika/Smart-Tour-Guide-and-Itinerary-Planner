import type { Transaction } from '../../../../platform/database/index.ts';
import type { SeedApi } from '../../places.api.ts';
import { canonicalJsonBytes } from '../city-version/canonical-json.ts';
import type { CityBuildApi, CityBuildReport } from '../city-version/city-build.ts';
import type { KeyPlacesApi, KeyPlacesReport } from '../../places.api.ts';
import type { PopularityApi, PopularityRunReport } from '../popularity/popularity.api.ts';
import { seedOfContent } from '../seed/seed-files.ts';
import type { CityFile } from './city-file.ts';
import { type ExtractDatabaseSettings, withExtractDatabase } from './extract-database.ts';
import { type ExtractSeedReport, seedFromExtract } from './extract-seed.ts';
import { EXTRACT_ROLE } from './extract-streets.ts';
import type { SourceSnapshot, SourceSnapshots } from './source-snapshots.ts';

export const CITY_FROM_EXTRACT = Symbol('CityFromExtract');

/** The role of the seed a city was loaded from, among the inputs it records. */
export const SEED_ROLE = 'seed';
/** The role of the build of the world map the city's map is cut from. */
export const MAP_ROLE = 'map';
/** The Source of the seeds read here from extracts: files made here, kept as any snapshot is. */
export const SEED_SOURCE_ID = 'city-seeds';

/** The media type a seed is kept as. */
const SEED_MEDIA_TYPE = 'application/json';
/** The media type of an extract in the format of the map: `.osm.pbf`. */
const EXTRACT_MEDIA_TYPE = 'application/x-protobuf';

export interface CityFromExtractRequest {
  readonly cityId: string;
  /** The first day of the horizon, `YYYY-MM-DD`; left out, the day `now` falls on in the city. */
  readonly firstDay?: string;
  readonly now: Date;
}

/** One part of the run, and how long it took. */
export interface CityFromExtractPhase {
  readonly phase: 'fetch' | 'seed' | 'load' | 'popularity' | 'build';
  readonly milliseconds: number;
}

/** What a run did, for whoever started it to print. */
export interface CityFromExtractReport {
  readonly cityId: string;
  /** The extract the city was read from, the seed made of it, and the build of the map. */
  readonly extract: SourceSnapshot;
  readonly seed: SourceSnapshot;
  readonly map: SourceSnapshot;
  /** What the reader found in the extract. */
  readonly read: ExtractSeedReport;
  /** `false` when the base held the city already, loaded from this very seed. */
  readonly loaded: boolean;
  readonly popularity: PopularityRunReport;
  /** The list of Key Places as the new readings of popularity seed it (S1.3-05); `null` when it is not seeded here. */
  readonly keyPlaces: KeyPlacesReport | null;
  readonly build: CityBuildReport;
  readonly phases: readonly CityFromExtractPhase[];
}

/** The base holds the city, loaded from another seed or by other means: a seed is never merged. */
export class CityLoadedFromAnotherSeedError extends Error {
  constructor(
    readonly cityId: string,
    readonly recorded: string | null,
    readonly made: string,
  ) {
    super(
      `The base already holds the city "${cityId}", ${
        recorded === null
          ? 'loaded by other means than its extract'
          : `loaded from the seed ${recorded}`
      }, and its extract now gives the seed ${made}. A seed is loaded into an empty place and never merged: start from an empty base to load the new one. Nothing was changed.`,
    );
    this.name = 'CityLoadedFromAnotherSeedError';
  }
}

/** What the run asks of the rest of the module, each part as narrow as it is used. */
export interface CityFromExtractParts {
  readonly cityFiles: { read(cityId: string): Promise<CityFile> };
  readonly snapshots: SourceSnapshots;
  /** Where DuckDB finds its extension and spills, created at the first use. */
  readonly extractDatabase: () => Promise<ExtractDatabaseSettings>;
  readonly unitOfWork: { run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> };
  readonly seed: Pick<SeedApi, 'ensureSeedLoaded'>;
  readonly popularity: Pick<PopularityApi, 'refreshCity'>;
  /** Seeds the city's list of Key Places from the readings popularity kept (S1.3-05). */
  readonly keyPlaces?: Pick<KeyPlacesApi, 'seedKeyPlaces'>;
  readonly build: Pick<CityBuildApi, 'buildCity'>;
}

export interface CityFromExtractApi {
  /**
   * Makes the city of the file `data/cities/<city>.json` from the extract of
   * its country, and publishes its version.
   */
  buildFromExtract(request: CityFromExtractRequest): Promise<CityFromExtractReport>;
}

/**
 * The first city from the extract of its country (S1.1-10; ADR-0031,
 * point 16): the job `city-from-extract` runs this.
 *
 * 1. **Fetch** the extract the city's file names, once: kept in the private
 *    bucket under its hash; when the Source's checksum is that of a kept
 *    snapshot, nothing is downloaded.
 * 2. **Seed.** Read the city's Places, Territories, Entrances and areas from
 *    the extract with DuckDB, as the format of a seed holds them, and keep
 *    the seed in the private bucket under its hash.
 * 3. **Load** the seed into the base, and record in the same unit of work
 *    what the city is built from: the extract — its streets come from it —,
 *    the seed, and the build of the world map its map is cut from.
 * 4. **Popularity**: the composite of its Sources, for the Places loaded.
 * 5. **Build and publish** the version.
 *
 * Every step is a function of what it reads, so the same extract and the same
 * city file give the same seed snapshot, the same inputs and the same
 * version. The base is never merged: a city loaded from another seed is
 * refused, and nothing is changed.
 */
export class CityFromExtract implements CityFromExtractApi {
  constructor(private readonly parts: CityFromExtractParts) {}

  async buildFromExtract(request: CityFromExtractRequest): Promise<CityFromExtractReport> {
    const { cityFiles, snapshots, unitOfWork, seed, popularity, build } = this.parts;
    const phases: CityFromExtractPhase[] = [];
    const time = async <Result>(
      phase: CityFromExtractPhase['phase'],
      work: () => Promise<Result>,
    ): Promise<Result> => {
      const started = performance.now();
      const result = await work();
      phases.push({ phase, milliseconds: Math.round(performance.now() - started) });
      return result;
    };

    const city = await cityFiles.read(request.cityId);

    const extract = await time('fetch', () =>
      snapshots.fetch({
        sourceId: city.extract.sourceId,
        address: city.extract.address,
        mediaType: EXTRACT_MEDIA_TYPE,
        extension: 'osm.pbf',
        upstream: {
          ...(city.extract.checksumAddress === undefined
            ? {}
            : { checksumAddress: city.extract.checksumAddress }),
          date: city.extract.upstreamDate,
        },
        licence: city.extract.licence,
      }),
    );

    const { kept, read, document } = await time('seed', async () => {
      const path = await snapshots.localFile(extract);
      const settings = await this.parts.extractDatabase();
      const made = await withExtractDatabase(settings, (database) =>
        seedFromExtract(database, path, city),
      );
      const content = JSON.parse(JSON.stringify(made.seed)) as Parameters<
        typeof canonicalJsonBytes
      >[0];
      const seedSnapshot = await snapshots.keep({
        sourceId: SEED_SOURCE_ID,
        address: `derived:${extract.snapshotId}`,
        file: { content: canonicalJsonBytes(content) },
        mediaType: SEED_MEDIA_TYPE,
        extension: 'json',
        upstreamDate: extract.upstreamDate,
        licence: extract.licence,
      });
      return { kept: seedSnapshot, read: made.report, document: made.seed };
    });

    const map = await snapshots.reference({
      sourceId: city.map.sourceId,
      address: city.map.address,
      upstreamDate: city.map.upstreamDate,
      licence: city.map.licence,
    });

    const { loaded } = await time('load', () =>
      unitOfWork.run(async (tx) => {
        const origin = `seed ${kept.snapshotId} of ${extract.snapshotId}`;
        const outcome = await seed.ensureSeedLoaded(tx, {
          seed: seedOfContent(document, origin),
          origin,
        });
        if (!outcome.loaded) {
          const recorded = (await snapshots.cityInputs(city.cityId)).find(
            (input) => input.role === SEED_ROLE,
          );
          if (recorded?.snapshot.snapshotId !== kept.snapshotId) {
            throw new CityLoadedFromAnotherSeedError(
              city.cityId,
              recorded?.snapshot.snapshotId ?? null,
              kept.snapshotId,
            );
          }
        }
        await snapshots.recordCityInput(city.cityId, EXTRACT_ROLE, extract.snapshotId);
        await snapshots.recordCityInput(city.cityId, SEED_ROLE, kept.snapshotId);
        await snapshots.recordCityInput(city.cityId, MAP_ROLE, map.snapshotId);
        return outcome;
      }),
    );

    const ran = await time('popularity', () => popularity.refreshCity(city.cityId));
    const keyPlaces =
      this.parts.keyPlaces === undefined
        ? null
        : await this.parts.keyPlaces.seedKeyPlaces(city.cityId);
    const built = await time('build', () =>
      build.buildCity({
        cityId: city.cityId,
        now: request.now,
        ...(request.firstDay === undefined ? {} : { firstDay: request.firstDay }),
      }),
    );

    return {
      cityId: city.cityId,
      extract,
      seed: kept,
      map,
      read,
      loaded,
      popularity: ran,
      keyPlaces,
      build: built,
      phases,
    };
  }
}

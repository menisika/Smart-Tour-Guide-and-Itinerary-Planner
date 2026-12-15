import { type INestApplicationContext, Logger } from '@nestjs/common';

import type {
  CuratorDecisionsReport,
  KeyPlacesApi,
  PlacePhotosApi,
  PlaceReferrers,
  PopularityApi,
} from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';
import { keyPlacesLine } from './city-from-extract.job.ts';
import { cityBuildLines, type CityBuilder } from './city-build.job.ts';
import { photoReadingLines } from './demo-area.job.ts';
import { gatheringLines, type PlacesGatherer } from './places-gather.job.ts';

/** What the job needs of the places module: the frame of the town, loaded once, in a unit of work of its own. */
export interface FixedCityFrame {
  /** Loads the regions, calendar, city and areas of the seed unless its city is in the base, and names the city. */
  ensureLoaded(seedDir: string): Promise<{ readonly cityId: string; readonly loaded: boolean }>;
}

/** What of the fixed town the configuration names. */
export interface FixedTownFiles {
  /** The folder of its seed: the frame of the town, and what its popularity is recorded by. */
  readonly seedDir: string | null;
  readonly gatheringFile: string | null;
  /** The answers its Source doubles serve. */
  readonly recordings: string | null;
  /** The decisions of its Curator. */
  readonly decisions: string | null;
}

/** The job was started and the configuration does not name a file of the town. */
export class FixedCityNotConfiguredError extends Error {
  constructor(variable: string) {
    super(
      `${variable} is not set: the job fixed-city gathers the fixed town from the Source doubles the configuration names.`,
    );
    this.name = 'FixedCityNotConfiguredError';
  }
}

/** The town's Sources failed on its first gathering: there is nothing to build. */
export class FixedTownNotGatheredError extends Error {
  constructor(failures: readonly string[]) {
    super(
      `The Sources of the fixed town could not be read and its base holds none of its Places: ${failures.join('; ')}`,
    );
    this.name = 'FixedTownNotGatheredError';
  }
}

function required(value: string | null, variable: string): string {
  if (value === null) throw new FixedCityNotConfiguredError(variable);
  return value;
}

/**
 * `job fixed-city`: puts the fixed town of the local environment on its feet
 * the way a real city is put (S1.3-04) — loads the town's frame (its regions,
 * calendar, city and areas) unless it is there, gathers and matches its
 * Places from the doubles of its Sources (the map and Wikidata, recorded
 * beside it), writes its Curator's decisions through the Curator's path,
 * composes the popularity its Sources of popularity are recorded to say,
 * seeds its list of Key Places from that, builds and publishes its
 * version, whose streets are those of the extract
 * the map Source keeps, and reads the photographs of its Places from the
 * answers recorded for Wikidata and Wikimedia Commons (S1.11-01). It reaches
 * no network.
 *
 * Over a base that holds the town loaded from its seed before, the gathering
 * adopts the Places there: every identifier stays.
 *
 * It may be run again at any time: a second run changes nothing in the base,
 * and a build of unchanged inputs publishes the version that is published
 * already, under the identifier it had.
 */
export function createFixedCityJob(parts: {
  readonly filesOf: (app: INestApplicationContext) => FixedTownFiles;
  readonly frameOf: (app: INestApplicationContext) => FixedCityFrame;
  readonly gathererOf: (app: INestApplicationContext) => PlacesGatherer & {
    applyCuratorDecisions(file: string): Promise<CuratorDecisionsReport>;
  };
  readonly referrersOf: (app: INestApplicationContext) => PlaceReferrers;
  readonly popularityOf: (app: INestApplicationContext) => Pick<PopularityApi, 'replayCity'>;
  readonly keyPlacesOf: (app: INestApplicationContext) => Pick<KeyPlacesApi, 'seedKeyPlaces'>;
  readonly builderOf: (app: INestApplicationContext) => CityBuilder;
  readonly photosOf: (app: INestApplicationContext) => Pick<PlacePhotosApi, 'readPhotos'>;
  /** The clock, so that a test can fix the day the horizon starts on. */
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'fixed-city',
    description:
      'gather the fixed town from the doubles of its Sources, write its Curator’s decisions, compose its recorded popularity, then build and publish its city version',

    async run(app) {
      const logger = new Logger('fixed-city');
      const files = parts.filesOf(app);
      const seedDir = required(files.seedDir, 'FIXED_CITY_SEED_DIR');
      const gatheringFile = required(files.gatheringFile, 'FIXED_CITY_GATHERING');
      const recordings = required(files.recordings, 'FIXED_CITY_SOURCES');

      const { cityId, loaded } = await parts.frameOf(app).ensureLoaded(seedDir);
      logger.log(
        loaded
          ? `Loaded the frame of "${cityId}" — its regions, calendar, city and areas — from ${seedDir}.`
          : `The base already holds "${cityId}"; its frame was not loaded again.`,
      );

      const gatherer = parts.gathererOf(app);
      const report = await gatherer.gather({
        gatheringFile,
        recordings,
        referrers: parts.referrersOf(app),
      });
      const gathered = gatheringLines(report);
      for (const line of gathered.lines) logger.log(line);
      for (const warning of gathered.warnings) logger.warn(warning);
      if (report.placesHeld === 0) throw new FixedTownNotGatheredError(report.failures);

      if (files.decisions !== null) {
        const decided = await gatherer.applyCuratorDecisions(files.decisions);
        logger.log(
          `The Curator's decisions: ${String(decided.written)} written, ${String(decided.held)} held already.`,
        );
        if (decided.unlinked.length > 0) {
          logger.warn(
            `Decisions about records linked to no Place: ${decided.unlinked.join(', ')}.`,
          );
        }
      }

      const popularity = await parts.popularityOf(app).replayCity(cityId, seedDir);
      logger.log(
        `Composed the popularity of ${String(popularity.placeCount)} Places of "${cityId}" from ${String(popularity.sources.length)} recorded Sources.`,
      );
      logger.log(`${keyPlacesLine(await parts.keyPlacesOf(app).seedKeyPlaces(cityId))}.`);

      const now = (parts.now ?? (() => new Date()))();
      const summary = await parts.builderOf(app).buildCity({ cityId, now });
      const { lines, warnings } = cityBuildLines(summary);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);

      const photos = photoReadingLines(
        await parts.photosOf(app).readPhotos({ cityId, items: null, recordings, now }),
      );
      for (const line of photos.lines) logger.log(line);
      for (const warning of photos.warnings) logger.warn(warning);
    },
  };
}

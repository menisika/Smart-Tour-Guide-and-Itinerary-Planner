import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { FixedTownSourcesApi, PopularityApi } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';
import { cityBuildLines, type CityBuilder } from './city-build.job.ts';

/** What the job needs of the places module: the seed, loaded once, in a unit of work of its own. */
export interface FixedCitySeed {
  /** Loads the seed unless its city is in the base already, and names the city. */
  ensureLoaded(seedDir: string): Promise<{ readonly cityId: string; readonly loaded: boolean }>;
}

/** The job was started and the configuration names no seed. */
export class FixedCitySeedNotConfiguredError extends Error {
  constructor() {
    super(
      'FIXED_CITY_SEED_DIR is not set: the job loads the seed of the fixed town from the folder it names.',
    );
    this.name = 'FixedCitySeedNotConfiguredError';
  }
}

/**
 * `job fixed-city`: puts the fixed town of the local environment on its feet
 * (S1.1-06) — loads its seed into the base unless it is there, gathers its
 * map Source from its double and records the extract it keeps as the town's
 * input, so that the graph and the matrix are built from the snapshot of the
 * map Source (S1.3-03), composes the popularity of its Places from what its
 * Sources are recorded to say beside the seed (S1.1-11), then builds and
 * publishes its city version. It reaches no network: the seed, the recorded
 * answers of its Sources and the map archive come with the image.
 *
 * Where the configuration names no Sources of the town, the map is not
 * gathered and the build reads the streets the configuration names, as
 * before S1.3-03.
 *
 * It may be run again at any time. A town that is loaded is left as it is,
 * and a build of unchanged inputs publishes the version that is published
 * already, under the identifier it had.
 */
export function createFixedCityJob(parts: {
  readonly seedDirOf: (app: INestApplicationContext) => string | null;
  readonly seedOf: (app: INestApplicationContext) => FixedCitySeed;
  readonly popularityOf: (app: INestApplicationContext) => Pick<PopularityApi, 'replayCity'>;
  /** The town's Sources from their doubles, or `null` when the configuration names none. */
  readonly sourcesOf?: (
    app: INestApplicationContext,
  ) => Pick<FixedTownSourcesApi, 'gatherMap'> | null;
  readonly builderOf: (app: INestApplicationContext) => CityBuilder;
  /** The clock, so that a test can fix the day the horizon starts on. */
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'fixed-city',
    description:
      'load the seed of the fixed town unless it is there, compose its recorded popularity, then build and publish its city version',

    async run(app) {
      const logger = new Logger('fixed-city');
      const seedDir = parts.seedDirOf(app);
      if (seedDir === null) throw new FixedCitySeedNotConfiguredError();

      const { cityId, loaded } = await parts.seedOf(app).ensureLoaded(seedDir);
      logger.log(
        loaded
          ? `Loaded the seed of "${cityId}" from ${seedDir}.`
          : `The base already holds "${cityId}"; the seed was not loaded again.`,
      );

      const sources = parts.sourcesOf?.(app) ?? null;
      if (sources === null) {
        logger.log('No Sources of the town are configured: the streets are read from their file.');
      } else {
        const map = await sources.gatherMap(cityId);
        logger.log(
          map.line.state === 'succeeded'
            ? `Gathered the map of "${cityId}" from its Source double: ${String(map.line.records?.fetched ?? 0)} records; the graph is built from the extract ${map.extractSnapshotId}.`
            : `The map Source of "${cityId}" failed (${map.line.failure ?? 'no reason'}); the extract ${map.extractSnapshotId} stays in force.`,
        );
      }

      const popularity = await parts.popularityOf(app).replayCity(cityId, seedDir);
      logger.log(
        `Composed the popularity of ${String(popularity.placeCount)} Places of "${cityId}" from ${String(popularity.sources.length)} recorded Sources.`,
      );

      const summary = await parts
        .builderOf(app)
        .buildCity({ cityId, now: (parts.now ?? (() => new Date()))() });
      const { lines, warnings } = cityBuildLines(summary);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);
    },
  };
}

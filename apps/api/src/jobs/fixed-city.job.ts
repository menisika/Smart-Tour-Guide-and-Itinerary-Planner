import { type INestApplicationContext, Logger } from '@nestjs/common';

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
 * (S1.1-06) — loads its seed into the base unless it is there, then builds and
 * publishes its city version. It reaches no network: the seed, the streets
 * and the map archive come with the image.
 *
 * It may be run again at any time. A town that is loaded is left as it is,
 * and a build of unchanged inputs publishes the version that is published
 * already, under the identifier it had.
 */
export function createFixedCityJob(parts: {
  readonly seedDirOf: (app: INestApplicationContext) => string | null;
  readonly seedOf: (app: INestApplicationContext) => FixedCitySeed;
  readonly builderOf: (app: INestApplicationContext) => CityBuilder;
  /** The clock, so that a test can fix the day the horizon starts on. */
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'fixed-city',
    description:
      'load the seed of the fixed town unless it is there, then build and publish its city version',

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

      const summary = await parts
        .builderOf(app)
        .buildCity({ cityId, now: (parts.now ?? (() => new Date()))() });
      const { lines, warnings } = cityBuildLines(summary);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);
    },
  };
}

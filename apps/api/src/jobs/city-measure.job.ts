import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { BatchJob } from './batch-job.ts';

/**
 * What the job asks of the places module: the measures of the published
 * version of one city, as lines to print (`CityBuildApi.measureCity` and
 * `cityMeasureLines`, S1.1-10).
 */
export interface CityMeasurer {
  measureCityLines(cityId: string): Promise<readonly string[]>;
}

const USAGE = 'Usage: job city-measure <city>';

/**
 * The job `city-measure`: prints how far the Places of a city's published
 * version stand from the streets they are joined to, and how many opening
 * hours depend on sunrise or sunset — the two numbers S1.2-05 records. It
 * reads and changes nothing else.
 *
 *     job city-measure <city>
 */
export function createCityMeasureJob(
  measurerOf: (app: INestApplicationContext) => CityMeasurer,
): BatchJob {
  return {
    name: 'city-measure',
    description: `measure the published version of one city for S1.2-05: ${USAGE.slice(7)}`,

    async run(app, args) {
      const [cityId, ...rest] = args;
      if (cityId === undefined || cityId === '' || rest.length > 0) {
        throw new Error(`One city is measured at a time. ${USAGE}`);
      }
      const logger = new Logger('city-measure');
      for (const line of await measurerOf(app).measureCityLines(cityId)) logger.log(line);
    },
  };
}

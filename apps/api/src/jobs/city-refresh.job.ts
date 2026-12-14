import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { CityRefreshApi, CityVersionReferrers } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';

const USAGE = 'Usage: job city-refresh [<city>]';

/**
 * `job city-refresh [<city>]` (S1.3-07; ADR-0029, point 7): the daily
 * refresh the hourly tick launches once a day — every published city, or the
 * one named. A city publishes a new version only when something the planner
 * reads has changed; then the versions that nothing refers to and that are
 * not published are removed.
 */
export function createCityRefreshJob(parts: {
  readonly refreshOf: (app: INestApplicationContext) => CityRefreshApi;
  readonly referrersOf: (app: INestApplicationContext) => CityVersionReferrers;
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'city-refresh',
    description:
      'refresh the horizon of every published city, publishing a new version only where something the planner reads changed',
    async run(app, args) {
      if (args.length > 1) throw new Error(USAGE);
      const [cityId] = args;
      const logger = new Logger('city-refresh');
      const reports = await parts.refreshOf(app).refresh({
        ...(cityId === undefined ? {} : { cityId }),
        now: parts.now?.() ?? new Date(),
        referrers: parts.referrersOf(app),
      });
      if (reports.length === 0) logger.log('No city is published: nothing to refresh.');
      for (const report of reports) {
        logger.log(
          `${report.cityId}: ${report.outcome}, version ${report.versionId}` +
            (report.reasons.length === 0 ? '' : ` — ${report.reasons.join('; ')}`) +
            (report.reused.length === 0 ? '' : `; reused ${report.reused.join(', ')}`) +
            `; ${String(report.removedVersions.length)} versions and ${String(report.removedBlobs)} files removed`,
        );
      }
    },
  };
}

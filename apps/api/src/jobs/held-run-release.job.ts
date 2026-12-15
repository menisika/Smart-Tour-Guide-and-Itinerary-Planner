import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { GatheringReport, PlaceReferrers } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';
import { gatheringLines } from './places-gather.job.ts';

/** What the job asks of the places module: the gathering that applies a released run. */
export interface HeldRunReleaser {
  applyRelease(heldRunId: string, referrers: PlaceReferrers, now: Date): Promise<GatheringReport>;
}

const USAGE = 'Usage: job held-run-release <held run>';

/**
 * `job held-run-release <held run>` (S1.3-08; ADR-0031, point 12): applies a
 * run a Curator released in the console — the gathering of its country
 * again, on the snapshots in force, which are the held run's, with its
 * limits lifted — and marks it released in the same unit of work. The
 * console launches it once the release is committed; a run that is not
 * being released is refused, and nothing is applied.
 */
export function createHeldRunReleaseJob(parts: {
  readonly releaserOf: (app: INestApplicationContext) => HeldRunReleaser;
  readonly referrersOf: (app: INestApplicationContext) => PlaceReferrers;
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'held-run-release',
    description:
      'apply a run of the base held for a Curator and released in the console: its changes, as its Sources said them',
    async run(app, args) {
      const [heldRunId] = args;
      if (heldRunId === undefined || args.length !== 1) throw new Error(USAGE);
      const logger = new Logger('held-run-release');
      const report = await parts
        .releaserOf(app)
        .applyRelease(heldRunId, parts.referrersOf(app), parts.now?.() ?? new Date());
      const { lines, warnings } = gatheringLines(report);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);
      if (!report.applied) {
        throw new Error(
          `The held run ${heldRunId} was not applied: a Source it was read from cannot be read again. ${report.failures.join('; ')}`,
        );
      }
      logger.log(`The held run ${heldRunId} is released: its changes are applied.`);
    },
  };
}

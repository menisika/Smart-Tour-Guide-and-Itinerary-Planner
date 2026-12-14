import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { FreshnessRunReport, PlaceReferrers } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';

/** What the job asks of the places module: one run of one Freshness Check. */
export interface FreshnessCheckRunner {
  run(checkId: string, referrers: PlaceReferrers, now: Date): Promise<FreshnessRunReport>;
}

const USAGE = 'Usage: job freshness-check <map | wikidata | popularity | website>';

/**
 * `job freshness-check <check>` (S1.3-07; ADR-0031, point 15): runs one
 * Freshness Check to its end and exits — the job the hourly tick launches
 * for each row of the table that is due, and a Curator's start by hand.
 * What it read and wrote is on the lines of the ledger and on the row of the
 * check; a Source that does not answer changes nothing, and the job fails so
 * that its launch says so.
 */
export function createFreshnessCheckJob(parts: {
  readonly runnerOf: (app: INestApplicationContext) => FreshnessCheckRunner;
  readonly referrersOf: (app: INestApplicationContext) => PlaceReferrers;
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'freshness-check',
    description:
      'run one Freshness Check — the map, Wikidata, the Sources of popularity, or the websites of the Places, whose durable workflow it enqueues for the worker — and write what it finds as change records',
    async run(app, args) {
      const [checkId] = args;
      if (checkId === undefined || args.length !== 1) throw new Error(USAGE);
      const logger = new Logger('freshness-check');
      const report = await parts
        .runnerOf(app)
        .run(checkId, parts.referrersOf(app), parts.now?.() ?? new Date());
      for (const line of report.lines) logger.log(line);
      if (report.outcome === 'failed') {
        throw new Error(
          `The Freshness Check "${checkId}" read a Source that did not answer: nothing of it changed, and the last snapshot stays in force. ${report.failures.join('; ')}`,
        );
      }
    },
  };
}

import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { GatheringReport, GatherRequest, PlaceReferrers } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';

/** What the job asks of the places module: one gathering of a country. */
export interface PlacesGatherer {
  gather(request: GatherRequest): Promise<GatheringReport>;
}

/** The job was started with no file and the configuration names none of the fixed town's. */
export class GatheringNotConfiguredError extends Error {
  constructor() {
    super(
      'FIXED_CITY_GATHERING is not set: without an argument the job gathers the fixed town from the doubles of its Sources, with the gathering file it names.',
    );
    this.name = 'GatheringNotConfiguredError';
  }
}

const USAGE = 'Usage: job places-gather [<gathering file of a country>]';

/** What a gathering did, as the job prints it: one line a step. */
export function gatheringLines(report: GatheringReport): {
  readonly lines: readonly string[];
  readonly warnings: readonly string[];
} {
  const lines = report.lines.map((line) =>
    line.state === 'succeeded'
      ? `${line.sourceId}: ${String(line.records?.fetched ?? 0)} records (${String(line.records?.added ?? 0)} added, ${String(line.records?.altered ?? 0)} altered, ${String(line.records?.removed ?? 0)} removed), ${String(line.requests.sent)} requests; snapshot ${line.snapshotId ?? ''}`
      : `${line.sourceId}: failed — ${line.failure ?? 'no reason'}`,
  );
  if (!report.applied) {
    return {
      lines,
      warnings: [
        `A Source failed: nothing was matched or applied, and the last snapshot of every Source stays in force. ${report.failures.join('; ')}`,
      ],
    };
  }
  if (report.heldRun != null) {
    const { heldRunId, verdict } = report.heldRun;
    return {
      lines,
      warnings: [
        `Held for a Curator as run ${heldRunId}: it would close ${String(verdict.closures)} Places (limit ${String(verdict.limits.closures)})` +
          (verdict.area === null
            ? ''
            : ` and change ${String(verdict.area.changed)} of the ${String(verdict.area.places)} Places of ${verdict.area.areaId}`) +
          '. Nothing of it was applied; the Administrators were alerted, and a Curator releases or discards it in the console.',
      ],
    };
  }
  const { changes } = report;
  return {
    lines: [
      ...lines,
      `${String(report.created)} Places made, ${String(report.adopted)} Places of a seed adopted, ${String(report.linked)} records linked; ${String(report.unnamed)} records named in no Source made no Place.`,
      `Doubtful matches: ${String(report.queued)} queued for a Curator, ${String(report.doubtfulElsewhere)} left unmatched where no Curator looks.`,
      `What the Sources say of the Places they gave before: ${String(changes.applied)} applied, ${String(changes.proposed)} proposed to a Curator, ${String(changes.confirmed)} confirmed, ${String(changes.kept)} kept as they are, ${String(changes.unchanged)} said before; ${String(report.parentsChanged)} parents changed.`,
    ],
    warnings: [],
  };
}

/**
 * `job places-gather [<gathering file>]` (S1.3-04; ADR-0030, point 8): gathers
 * every Source of a country, matches its records to Places, writes what it
 * finds as change records, and recomputes the tree.
 *
 * With no argument it gathers the fixed town's invented country from the
 * doubles of its Sources — the answers recorded beside it — so nothing
 * leaves the machine. With a gathering file it gathers that country from its
 * Sources over the network.
 */
export function createPlacesGatherJob(parts: {
  /** The fixed town's gathering file and recorded answers, or `null` where the configuration names none. */
  readonly fixedTownOf: (app: INestApplicationContext) => {
    readonly gatheringFile: string | null;
    readonly recordings: string | null;
  };
  readonly gathererOf: (app: INestApplicationContext) => PlacesGatherer;
  readonly referrersOf: (app: INestApplicationContext) => PlaceReferrers;
}): BatchJob {
  return {
    name: 'places-gather',
    description:
      'gather every Source of a country, match its records to Places through change records, and recompute the tree',

    async run(app, args) {
      const logger = new Logger('places-gather');
      if (args.length > 1) throw new Error(USAGE);
      const [file] = args;
      const fixedTown = parts.fixedTownOf(app);
      const request: GatherRequest =
        file === undefined
          ? {
              gatheringFile: fixedTown.gatheringFile ?? '',
              recordings: fixedTown.recordings,
              referrers: parts.referrersOf(app),
            }
          : { gatheringFile: file, recordings: null, referrers: parts.referrersOf(app) };
      if (request.gatheringFile === '') throw new GatheringNotConfiguredError();

      const report = await parts.gathererOf(app).gather(request);
      const { lines, warnings } = gatheringLines(report);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);
      if (!report.applied) process.exitCode = 1;
    },
  };
}

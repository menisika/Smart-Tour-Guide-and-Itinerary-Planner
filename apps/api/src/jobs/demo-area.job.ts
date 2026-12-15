import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { NarrationReport, PreparationReport } from '../modules/knowledge/index.ts';
import type { DemoArea, PhotoReadingReport } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';

/** The stages of preparing a demo area, in the order they run. Later parts of S1.11-01 add theirs. */
export const DEMO_AREA_STAGES = ['photos', 'knowledge', 'voice'] as const;
export type DemoAreaStage = (typeof DEMO_AREA_STAGES)[number];

const USAGE = `Usage: job demo-area <name of a file of data/demo-areas, without .json> [${DEMO_AREA_STAGES.join(' | ')} …]`;

/** The job was started without the area it is to prepare, or with a stage it does not know. */
export class DemoAreaUsageError extends Error {
  constructor(problem: string) {
    super(`${problem} ${USAGE}`);
    this.name = 'DemoAreaUsageError';
  }
}

/** A stage of the preparation did not finish: what it did is kept, and the next run goes on from there. */
export class DemoAreaStageError extends Error {
  constructor(stage: DemoAreaStage, problem: string) {
    super(`The stage "${stage}" did not finish: ${problem}. Run the job again to go on.`);
    this.name = 'DemoAreaStageError';
  }
}

/** Reads what follows the name of the job: the area, then the stages to run — every one when none is named. */
export function demoAreaArguments(args: readonly string[]): {
  readonly area: string;
  readonly stages: readonly DemoAreaStage[];
} {
  const [area, ...named] = args;
  if (area === undefined || area === '') throw new DemoAreaUsageError('No demo area was named.');
  const known = DEMO_AREA_STAGES as readonly string[];
  const unknown = named.filter((stage) => !known.includes(stage));
  if (unknown.length > 0) {
    throw new DemoAreaUsageError(
      `No stage is called ${unknown.map((one) => `"${one}"`).join(', ')}.`,
    );
  }
  const stages =
    named.length === 0 ? DEMO_AREA_STAGES : DEMO_AREA_STAGES.filter((one) => named.includes(one));
  return { area, stages };
}

/** What a reading of photographs did, one line per thing worth knowing; the second list is what needs a look. */
export function photoReadingLines(report: PhotoReadingReport): {
  readonly lines: string[];
  readonly warnings: string[];
} {
  const refused = Object.entries(report.refused).sort(([a], [b]) => (a < b ? -1 : 1));
  const refusedCount = refused.reduce((sum, [, count]) => sum + count, 0);
  const requests = Object.entries(report.requests)
    .map(
      ([sourceId, tally]) =>
        `${sourceId} ${String(tally.sent)} sent, ${String(tally.throttled)} asked to wait, ${String(tally.failed)} failed`,
    )
    .join('; ');
  const lines = [
    `Photographs of "${report.cityId}": ${String(report.asked)} Places with a Wikidata item, ${String(report.alreadyRead)} read before and left alone`,
    `Kept ${String(report.kept)}; no image on the item ${String(report.noImage)}; licence that does not allow reuse ${String(refusedCount)}${refused.length === 0 ? '' : ` (${refused.map(([licence, count]) => `${licence} ${String(count)}`).join(', ')})`}; author not stated ${String(report.noAuthor)}`,
    `Requests: ${requests}`,
  ];
  const warnings = [
    ...(report.unknownItems.length === 0
      ? []
      : [`No Place of "${report.cityId}" has the items ${report.unknownItems.join(', ')}`]),
    ...report.failed.map((failure) => `Not read, left to the next run: ${failure}`),
    ...(report.stopped === null ? [] : [`The reading stopped: ${report.stopped}`]),
  ];
  return { lines, warnings };
}

/** What a preparation of Dossiers and Stories did, one line per thing worth knowing; the second list is what needs a look. */
export function knowledgeLines(report: PreparationReport): {
  readonly lines: string[];
  readonly warnings: string[];
} {
  const { dossiers, stories } = report;
  const requests = Object.entries(report.requests)
    .map(
      ([sourceId, tally]) =>
        `${sourceId} ${String(tally.sent)} sent, ${String(tally.throttled)} asked to wait, ${String(tally.failed)} failed`,
    )
    .join('; ');
  const lines = [
    `Dossiers of "${report.cityId}": ${String(report.asked)} Places with a Wikidata item, ${String(dossiers.before)} complete before and left alone`,
    `Compiled ${String(dossiers.compiled)}, of them ${String(dossiers.waitingForModel)} waiting for a model to read their articles; facts admitted ${String(dossiers.factsAdmitted)}, rejected ${String(dossiers.factsRejected)} (no sentence of their source)`,
    `Stories: ${String(stories.before)} kept before; written ${String(stories.written)}, withheld ${String(stories.withheld)}, sentences rejected ${String(stories.sentencesRejected)} (no fact of the Dossier); Places with no fact ${String(stories.noFacts)}`,
    `Models: ${report.models.length === 0 ? 'none asked' : report.models.join(', ')}`,
    `Requests: ${requests}`,
  ];
  const warnings = [
    ...(report.unknownItems.length === 0
      ? []
      : [`No Place of "${report.cityId}" has the items ${report.unknownItems.join(', ')}`]),
    ...(report.modelGone === null
      ? []
      : [`${report.modelGone}: what needs a model waits for the next run`]),
    ...report.failed.map((failure) => `Not done, left to the next run: ${failure}`),
    ...(report.stopped === null ? [] : [`The reading stopped: ${report.stopped}`]),
  ];
  return { lines, warnings };
}

/** What the job asks of the places and knowledge modules. */
export interface DemoAreaParts {
  readonly demoArea: (name: string) => Promise<DemoArea>;
  readonly readPhotos: (request: {
    readonly cityId: string;
    readonly items: readonly string[];
    readonly now: Date;
  }) => Promise<PhotoReadingReport>;
  readonly prepareKnowledge: (request: {
    readonly cityId: string;
    readonly items: readonly string[];
    readonly now: Date;
  }) => Promise<PreparationReport>;
  readonly narrate: (request: {
    readonly cityId: string;
    readonly items: readonly string[];
    readonly now: Date;
  }) => Promise<NarrationReport>;
}

/**
 * The job `demo-area` (S1.11-01): prepares the demo area that
 * `data/demo-areas/<name>.json` draws, stage by stage —
 *
 * - **photos**: the photograph of each of its Places from Wikimedia Commons,
 *   with its author and licence, kept in the public bucket;
 * - **knowledge**: the Dossier of each of its Places — the claims of its
 *   Wikidata item, and the facts a model takes from its articles — and its
 *   Place Story in Russian and English, written by a model from it. With no
 *   model the Dossiers keep their claims and wait; the run says so.
 * - **voice**: the Narration of each Story — every sentence spoken in the
 *   voice configuration gives its language, kept in the public bucket.
 *
 * Each stage leaves alone what it did before, so the job may be run again at
 * any time: a second run asks the Sources nothing and changes nothing. A
 * stage that stops keeps what it did, fails the job, and the next run goes
 * on from there.
 *
 *     job demo-area <area> [<stage> …]
 */
export function createDemoAreaJob(parts: {
  readonly partsOf: (app: INestApplicationContext) => DemoAreaParts;
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'demo-area',
    description:
      'prepare the demo area of a file of data/demo-areas, stage by stage — photographs first: job demo-area <area> [<stage> …]',

    async run(app, args) {
      const logger = new Logger('demo-area');
      const { area: name, stages } = demoAreaArguments(args);
      const { demoArea, readPhotos, prepareKnowledge, narrate } = parts.partsOf(app);
      const area = await demoArea(name);
      logger.log(
        `Demo area "${area.name}" of "${area.cityId}": ${String(area.places.length)} Places.`,
      );

      const runs: Readonly<Record<DemoAreaStage, () => Promise<void>>> = {
        photos: async () => {
          const report = await readPhotos({
            cityId: area.cityId,
            items: area.places.map((place) => place.item),
            now: (parts.now ?? (() => new Date()))(),
          });
          const { lines, warnings } = photoReadingLines(report);
          for (const line of lines) logger.log(line);
          for (const warning of warnings) logger.warn(warning);
          if (report.stopped !== null) throw new DemoAreaStageError('photos', report.stopped);
        },
        knowledge: async () => {
          const report = await prepareKnowledge({
            cityId: area.cityId,
            items: area.places.map((place) => place.item),
            now: (parts.now ?? (() => new Date()))(),
          });
          const { lines, warnings } = knowledgeLines(report);
          for (const line of lines) logger.log(line);
          for (const warning of warnings) logger.warn(warning);
          if (report.stopped !== null) throw new DemoAreaStageError('knowledge', report.stopped);
        },
        voice: async () => {
          const report = await narrate({
            cityId: area.cityId,
            items: area.places.map((place) => place.item),
            now: (parts.now ?? (() => new Date()))(),
          });
          logger.log(
            `Narrations: ${String(report.narrated)} Stories narrated (${String(report.sentences)} sentences spoken), ${String(report.alreadyNarrated)} narrated before.`,
          );
          if (report.noVoice.length > 0) {
            logger.warn(`No voice is configured for: ${report.noVoice.join(', ')}.`);
          }
          if (report.stopped !== null) throw new DemoAreaStageError('voice', report.stopped);
        },
      };
      for (const stage of stages) await runs[stage]();
    },
  };
}

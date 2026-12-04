import { type INestApplicationContext, Logger } from '@nestjs/common';
import type { MeasuredRouteRunEntry, RouteRun, RouteRunEntry } from '@promenade/contracts';

import type { BatchJob } from './batch-job.ts';

/**
 * What the job asks of the planning module: send the requests of a file of
 * data and keep them as a named run. The job is written against this shape,
 * so that whoever registers it says where the runs come from.
 */
export interface RouteRunRecorder {
  recordFile(name: string): Promise<RouteRun>;
}

const USAGE = 'Usage: job route-run <name of a file of data/route-runs, without .json>';

/** The job was started without the run it is to send, or with more than it reads. */
export class RouteRunUsageError extends Error {
  constructor(problem: string) {
    super(`${problem} ${USAGE}`);
    this.name = 'RouteRunUsageError';
  }
}

/** Reads what follows the name of the job on the command line: the name of the run. */
export function routeRunArguments(args: readonly string[]): string {
  const [name, ...rest] = args;
  if (name === undefined || name === '') throw new RouteRunUsageError('No run was named.');
  if (rest.length > 0) {
    throw new RouteRunUsageError(`The job reads one name, and was given ${args.length} values.`);
  }
  return name;
}

/** A count with its noun, the noun in the plural unless the count is one. */
const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** What one request of a run gave, in one line. */
export function entryLine(entry: RouteRunEntry): string {
  const number = String(entry.position + 1).padStart(2, ' ');
  const { response, timings } = entry;
  let outcome: string;
  if (response === null) {
    outcome = `refused: ${entry.errorCode ?? 'no code'}`;
  } else if (response.answer.outcome === 'options') {
    const stops = response.answer.routes.map((offered) => offered.route.stops.length).join(', ');
    outcome = `${counted(response.answer.routes.length, 'option', 'options')} of ${stops} stops`;
  } else if (response.answer.outcome === 'infeasible') {
    outcome = `nothing fits: ${response.answer.reason}, ${counted(response.answer.relaxations.length, 'way', 'ways')} out`;
  } else {
    outcome = 'no further option';
  }
  const timed =
    timings === null
      ? ''
      : ` — prepare ${timings.prepareMillis} ms, plan ${timings.planMillis} ms, total ${timings.totalMillis} ms`;
  return `${number}. ${entry.label}: ${outcome}${timed}`;
}

/** Tenths as a decimal: 16 is "1.6". */
const tenths = (value: number) => `${Math.trunc(value / 10)}.${value % 10}`;

/**
 * The measures of each option of a request (S1.1-11), one line each, under
 * the line of the request: its character, the share of the time asked for it
 * uses, its stops and how many an hour, and the shares of them visited inside
 * and held by another option too. None for a request with no option.
 */
export function measureLines(entry: MeasuredRouteRunEntry): string[] {
  const routes = entry.response?.answer.outcome === 'options' ? entry.response.answer.routes : [];
  return entry.measures.map((measures) => {
    const character =
      routes.find(({ route }) => route.optionNumber === measures.optionNumber)?.route.character ??
      `option ${measures.optionNumber}`;
    return (
      `    ${character}: ${measures.timeUsedPercent} % of the time, ` +
      `${counted(measures.stopCount, 'stop', 'stops')} (${tenths(measures.stopsPerHourTenths)} an hour), ` +
      `${measures.insidePercent} % inside, ${measures.repeatedPercent} % in another option`
    );
  });
}

/**
 * `job route-run <name>`: sends the Route requests of
 * `data/route-runs/<name>.json` through the planning module, one after
 * another, and keeps them in the base with their answers and timings as a
 * run of that name (S1.1-10); it prints each request, and under it the
 * measures of each of its options (S1.1-11). The service page
 * `/routes-check` of the local environment draws it on the map of the city.
 *
 * It may be run again at any time: each run is kept beside the others, and
 * two runs of the same name are the same requests, to be compared after a
 * change of configuration or of the city's data. It reaches no network.
 */
export function createRouteRunJob(
  runsOf: (app: INestApplicationContext) => RouteRunRecorder,
): BatchJob {
  return {
    name: 'route-run',
    description:
      'send the Route requests of a file of data/route-runs and keep them with their answers as a named run',

    async run(app, args) {
      const name = routeRunArguments(args);
      const logger = new Logger('route-run');
      const run = await runsOf(app).recordFile(name);

      logger.log(
        `Run "${run.name}" of ${run.requestCount} requests in "${run.cityId}", ${run.finishedAt - run.startedAt} s: ${run.runId}`,
      );
      for (const entry of run.entries) {
        logger.log(entryLine(entry));
        for (const line of measureLines(entry)) logger.log(line);
      }
      logger.log(`The page of the local environment draws it: /routes-check?run=${run.runId}`);
    },
  };
}

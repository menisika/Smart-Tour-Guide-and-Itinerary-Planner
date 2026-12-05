import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { RouteBench, RouteBenchEntry, RouteBenchOptions } from '../modules/planning/index.ts';
import type { BatchJob } from './batch-job.ts';

/**
 * What the job asks of the planning module: send the requests of a file of
 * data and requests made from them, and time each answer.
 */
export interface RouteBencher {
  benchFile(name: string, options: RouteBenchOptions): Promise<RouteBench>;
}

/** How many requests the benchmark makes from those of the file (S1.1-12). */
export const GENERATED_REQUESTS = 100;
/** The seed they are made with: every benchmark asks the same. */
export const BENCH_SEED = 1212;
/** `NFR-4`: the time from request to answer at the 95th percentile, on a warm instance. */
export const NFR4_P95_MILLIS = 3000;
/** `NFR-4`: the first request after an idle period. */
export const NFR4_FIRST_MILLIS = 6000;
/** The code of a search that outlasted the limit: a benchmark with one has failed, whatever its percentile. */
const TIMED_OUT = 'planning.timed-out';

const USAGE =
  'Usage: job route-bench <name of a file of data/route-runs, without .json> [--repeat <times, 1 to 20>]';

/** The job was started without the run it is to send, or with what it does not read. */
export class RouteBenchUsageError extends Error {
  constructor(problem: string) {
    super(`${problem} ${USAGE}`);
    this.name = 'RouteBenchUsageError';
  }
}

/**
 * The benchmark ran, and missed `NFR-4`, had a search outlast the limit, or
 * gave a request two different answers.
 */
export class RouteBenchFailedError extends Error {
  constructor(problems: readonly string[]) {
    super(problems.join(' '));
    this.name = 'RouteBenchFailedError';
  }
}

/** Reads what follows the name of the job: the name of the run, and how many times to send each request. */
export function routeBenchArguments(args: readonly string[]): {
  name: string;
  repetitions: number;
} {
  const [name, ...rest] = args;
  if (name === undefined || name === '' || name.startsWith('--')) {
    throw new RouteBenchUsageError('No run was named.');
  }
  if (rest.length === 0) return { name, repetitions: 1 };
  const [flag, times, ...more] = rest;
  if (flag !== '--repeat' || times === undefined || more.length > 0) {
    throw new RouteBenchUsageError(`The job does not read "${rest.join(' ')}".`);
  }
  const repetitions = /^\d+$/.test(times) ? Number(times) : Number.NaN;
  if (!(repetitions >= 1 && repetitions <= 20)) {
    throw new RouteBenchUsageError(`"${times}" is no number of times from 1 to 20.`);
  }
  return { name, repetitions };
}

/** The value at a percentile of values sorted in ascending order, by the nearest rank. */
export function percentile(sorted: readonly number[], percent: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.max(1, Math.ceil((percent * sorted.length) / 100));
  return sorted[rank - 1] ?? 0;
}

/** What a benchmark measured, over every answer of every repetition. */
export interface RouteBenchSummary {
  readonly answers: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  /** The first answer of the benchmark: the first request after the start of the job. */
  readonly first: number;
  /** The requests refused, by code, in their first answer. */
  readonly refused: ReadonlyMap<string, number>;
  /** The labels of the requests whose repetitions gave different answers. */
  readonly unstable: readonly string[];
}

export function benchSummary(bench: RouteBench): RouteBenchSummary {
  const times = bench.entries.flatMap(({ millis }) => millis).sort((a, b) => a - b);
  const refused = new Map<string, number>();
  for (const { errorCode } of bench.entries) {
    if (errorCode !== null) refused.set(errorCode, (refused.get(errorCode) ?? 0) + 1);
  }
  return {
    answers: times.length,
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    max: times.at(-1) ?? 0,
    first: bench.entries[0]?.millis[0] ?? 0,
    refused,
    unstable: bench.entries
      .filter(({ distinctAnswers }) => distinctAnswers > 1)
      .map(({ label }) => label),
  };
}

/** A count with its noun, the noun in the plural unless the count is one. */
const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** What one request gave, and how long it took, in one line. */
export function benchEntryLine(entry: RouteBenchEntry): string {
  const number = String(entry.position + 1).padStart(3, ' ');
  const outcome =
    entry.outcome === 'refused'
      ? `refused: ${entry.errorCode ?? 'no code'}`
      : entry.outcome === 'options'
        ? counted(entry.optionCount, 'option', 'options')
        : entry.outcome;
  const times = entry.millis.length === 1 ? '' : ` (${entry.millis.join(', ')} ms)`;
  const stable = entry.distinctAnswers > 1 ? ` — ${entry.distinctAnswers} DIFFERENT ANSWERS` : '';
  return `${number}. ${String(entry.millis[0] ?? 0).padStart(5, ' ')} ms ${outcome}${times} — ${entry.label}${stable}`;
}

/**
 * `job route-bench <name> [--repeat <n>]`: the benchmark of `NFR-4`
 * (S1.1-12). It sends the Route requests of `data/route-runs/<name>.json`,
 * then {@link GENERATED_REQUESTS} requests made from them with a fixed seed,
 * one after another through the planning module, and times each from request
 * to answer. With `--repeat`, every request is sent that many times, and
 * every repetition must give the same Routes (`NFR-2`).
 *
 * It prints each request and the 50th and 95th percentiles, the slowest and
 * the first answer, and fails when the 95th percentile is over
 * {@link NFR4_P95_MILLIS}, the first answer over {@link NFR4_FIRST_MILLIS}, a
 * search outlasted the limit, or a request was answered two ways. Each request is
 * stored as a request of a run is; the benchmark keeps no run. It reaches no
 * network.
 */
export function createRouteBenchJob(
  bencherOf: (app: INestApplicationContext) => RouteBencher,
): BatchJob {
  return {
    name: 'route-bench',
    description:
      'time the Route requests of a file of data/route-runs and a hundred made from them against NFR-4',

    async run(app, args) {
      const { name, repetitions } = routeBenchArguments(args);
      const logger = new Logger('route-bench');
      const bench = await bencherOf(app).benchFile(name, {
        generated: GENERATED_REQUESTS,
        seed: BENCH_SEED,
        repetitions,
      });

      for (const entry of bench.entries) logger.log(benchEntryLine(entry));
      const summary = benchSummary(bench);
      const written = bench.entries.filter(({ generated }) => !generated).length;
      logger.log(
        `"${bench.name}" in "${bench.cityId}": ${written} requests of the file and ` +
          `${bench.entries.length - written} generated, ${counted(repetitions, 'time', 'times')} each — ` +
          `${summary.answers} answers.`,
      );
      logger.log(
        `From request to answer: p50 ${summary.p50} ms, p95 ${summary.p95} ms, the slowest ${summary.max} ms; ` +
          `the first request ${summary.first} ms (NFR-4: p95 at most ${NFR4_P95_MILLIS} ms, the first at most ${NFR4_FIRST_MILLIS} ms).`,
      );
      if (summary.refused.size > 0) {
        const codes = [...summary.refused].map(([code, count]) => `${code} ×${count}`);
        logger.log(`Refused: ${codes.join(', ')}.`);
      }
      if (repetitions > 1 && summary.unstable.length === 0) {
        logger.log(`Every request gave the same answer all ${repetitions} times (NFR-2).`);
      }

      const problems: string[] = [];
      if (summary.p95 > NFR4_P95_MILLIS) {
        problems.push(`The 95th percentile, ${summary.p95} ms, is over ${NFR4_P95_MILLIS} ms.`);
      }
      if (summary.first > NFR4_FIRST_MILLIS) {
        problems.push(`The first request, ${summary.first} ms, is over ${NFR4_FIRST_MILLIS} ms.`);
      }
      const timedOut = summary.refused.get(TIMED_OUT) ?? 0;
      if (timedOut > 0) {
        problems.push(
          `${counted(timedOut, 'search', 'searches')} outlasted the limit (${TIMED_OUT}).`,
        );
      }
      if (summary.unstable.length > 0) {
        problems.push(
          `${counted(summary.unstable.length, 'request was', 'requests were')} answered differently: ${summary.unstable.join('; ')}.`,
        );
      }
      if (problems.length > 0) throw new RouteBenchFailedError(problems);
    },
  };
}

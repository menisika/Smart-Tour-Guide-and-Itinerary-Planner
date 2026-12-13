import { type PlanningProblem, planningProblemSchema } from '@promenade/contracts';
import { planRoute } from '@promenade/planner';

import fixture from './fixture-problem.json';

/**
 * The timing of the planner on the phone (`NFR-4`: two seconds on a
 * mid-range phone; ADR-0005, point 6; ADR-0006, "Not verified"): the first
 * option of a fixed problem of 150 candidates, planned several times on the
 * engine of the phone, with nothing else running.
 */
export const TIMING_RUNS = 5;
/** What `NFR-4` allows a plan on the phone, in milliseconds. */
export const NFR4_PHONE_MS = 2000;

export interface PlannerTiming {
  /** Each run, in milliseconds, in the order they ran: the first carries the cold start. */
  readonly runsMs: readonly number[];
  readonly firstMs: number;
  readonly medianMs: number;
  readonly slowestMs: number;
  /** Whether the slowest run is within `NFR-4`. */
  readonly withinLimit: boolean;
  readonly candidates: number;
  /** The stops of the Route found: that the search found a real one. */
  readonly stops: number;
  /** The mode the JavaScript was built in: only a production build says anything of `NFR-4`. */
  readonly mode: 'production' | 'development';
  /** The engine that ran it. */
  readonly engine: 'hermes' | 'other';
}

/** The fixed problem: the file `tools/planner-suites` writes and a test there holds to. */
export function timingProblem(): PlanningProblem {
  return planningProblemSchema.parse(fixture);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Whether this JavaScript was built for production. */
export function buildMode(): PlannerTiming['mode'] {
  const flag: unknown = (globalThis as { __DEV__?: unknown }).__DEV__;
  return flag === true ? 'development' : 'production';
}

export function engineName(): PlannerTiming['engine'] {
  return 'HermesInternal' in globalThis ? 'hermes' : 'other';
}

/**
 * Plans the fixed problem `runs` times and measures each. It yields between
 * runs, so that the screen can say how far it has got.
 */
export async function timePlanner(options: {
  readonly runs?: number;
  readonly clock?: () => number;
  readonly onRun?: (done: number) => void;
  readonly problem?: PlanningProblem;
}): Promise<PlannerTiming> {
  const runs = Math.max(1, options.runs ?? TIMING_RUNS);
  const clock = options.clock ?? (() => globalThis.performance.now());
  const problem = options.problem ?? timingProblem();
  const runsMs: number[] = [];
  let stops = 0;

  for (let run = 0; run < runs; run += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const started = clock();
    const answer = planRoute(problem);
    runsMs.push(Math.round(clock() - started));
    stops = answer.outcome === 'route' ? answer.route.stops.length : 0;
    options.onRun?.(run + 1);
  }

  const slowestMs = Math.max(...runsMs);
  return {
    runsMs,
    firstMs: runsMs[0] ?? 0,
    medianMs: median(runsMs),
    slowestMs,
    withinLimit: slowestMs <= NFR4_PHONE_MS,
    candidates: problem.candidates.filter((candidate) => candidate.type === 'place').length,
    stops,
    mode: buildMode(),
    engine: engineName(),
  };
}

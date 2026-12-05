/**
 * One thread of the planner pool (ADR-0003, point 4; ADR-0006, point 10).
 *
 * The thread loads the planner and the verifier once, when it starts, and then
 * answers one request at a time: it plans, and checks the Route it planned
 * with the verifier, which shares no code with the planner (`RTE-6`). A run is
 * single-threaded, so the answer is the same as on the request's own thread
 * (`NFR-2`).
 *
 * Only plain data crosses the boundary of the thread: the planning problem of
 * `contracts` comes in, with its matrix as one block of memory, and the
 * answer and the violations go out.
 *
 * Rules of this file:
 * - it imports the planner, the verifier and the types of `contracts` — and
 *   nothing of the API, so that it stays a file a thread can load by itself;
 * - it holds erasable TypeScript only: from sources Node.js runs it as it is.
 */
import { parentPort } from 'node:worker_threads';

import {
  type FlatTravelTimes,
  type PlanningAnswer,
  type PlanningOptions,
  type PlanningProblem,
  type RouteViolation,
  unflattenTravelTimes,
} from '@promenade/contracts';
import { planFirstOptions, planRoute } from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';

/**
 * What a run is asked for: the option the problem's number names
 * (`planRoute`), or the first options of the request, each planned once
 * (`planFirstOptions`).
 */
export type PlanAsk = 'option' | 'first-options';

/**
 * What the pool sends to a thread: one planning problem, numbered by the pool.
 * The matrix of the problem comes apart, as one block of memory handed over
 * to the thread (`contracts`, `travel-transfer.ts`); the problem's own rows
 * are left empty.
 */
export interface PlanRequest {
  readonly id: number;
  readonly ask: PlanAsk;
  readonly problem: PlanningProblem;
  readonly travel: FlatTravelTimes;
}

/** The planner's answer for one option, and what the verifier found in its Route. */
export interface CheckedAnswer {
  readonly answer: PlanningAnswer;
  /** Empty for a Route the verifier accepts, and when the answer holds no Route. */
  readonly violations: readonly RouteViolation[];
}

/** The first options of a request, and what the verifier found in each of their Routes. */
export interface CheckedOptions {
  readonly answer: PlanningOptions;
  /**
   * For each Route of the answer, in its order, what the verifier found in it;
   * empty when the answer holds no Route.
   */
  readonly violations: readonly (readonly RouteViolation[])[];
}

/** What a run gave, by what it was asked for. */
export type PlanResult =
  | ({ readonly ask: 'option' } & CheckedAnswer)
  | ({ readonly ask: 'first-options' } & CheckedOptions);

/** What went wrong inside the planner or the verifier, as plain data. */
export interface PlanFailure {
  readonly name: string;
  readonly message: string;
  readonly stack: string | null;
}

/** What a thread sends back for the request with the same number. */
export type PlanReply =
  | { readonly id: number; readonly ok: true; readonly result: PlanResult }
  | { readonly id: number; readonly ok: false; readonly failure: PlanFailure };

function failureOf(error: unknown): PlanFailure {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack ?? null };
  }
  return { name: 'Error', message: String(error), stack: null };
}

function resultOf(ask: PlanAsk, problem: PlanningProblem): PlanResult {
  if (ask === 'option') {
    const answer = planRoute(problem);
    const violations = answer.outcome === 'route' ? verifyRoute(problem, answer.route) : [];
    return { ask, answer, violations };
  }
  const answer = planFirstOptions(problem);
  const violations =
    answer.outcome === 'options'
      ? answer.routes.map((route) =>
          verifyRoute({ ...problem, optionNumber: route.optionNumber }, route),
        )
      : [];
  return { ask, answer, violations };
}

function answerTo({ id, ask, problem, travel }: PlanRequest): PlanReply {
  try {
    const whole: PlanningProblem = {
      ...problem,
      travel: { avoidsStairs: problem.travel.avoidsStairs, seconds: unflattenTravelTimes(travel) },
    };
    return { id, ok: true, result: resultOf(ask, whole) };
  } catch (error) {
    // A failed run is an answer too: the thread stays and takes the next request.
    return { id, ok: false, failure: failureOf(error) };
  }
}

if (parentPort === null) {
  throw new Error('planner.worker is a worker thread of the planner pool; nothing imports it.');
}

const port = parentPort;
port.on('message', (request: PlanRequest) => {
  port.postMessage(answerTo(request));
});

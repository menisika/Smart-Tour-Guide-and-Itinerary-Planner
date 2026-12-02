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
 * `contracts` comes in, the answer and the violations go out.
 *
 * Rules of this file:
 * - it imports the planner, the verifier and the types of `contracts` — and
 *   nothing of the API, so that it stays a file a thread can load by itself;
 * - it holds erasable TypeScript only: from sources Node.js runs it as it is.
 */
import { parentPort } from 'node:worker_threads';

import type { PlanningAnswer, PlanningProblem, RouteViolation } from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';

/** What the pool sends to a thread: one planning problem, numbered by the pool. */
export interface PlanRequest {
  readonly id: number;
  readonly problem: PlanningProblem;
}

/** What went wrong inside the planner or the verifier, as plain data. */
export interface PlanFailure {
  readonly name: string;
  readonly message: string;
  readonly stack: string | null;
}

/** What a thread sends back for the request with the same number. */
export type PlanReply =
  | {
      readonly id: number;
      readonly ok: true;
      readonly answer: PlanningAnswer;
      /** What the verifier found in the planned Route; empty when there is no Route. */
      readonly violations: readonly RouteViolation[];
    }
  | { readonly id: number; readonly ok: false; readonly failure: PlanFailure };

function failureOf(error: unknown): PlanFailure {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack ?? null };
  }
  return { name: 'Error', message: String(error), stack: null };
}

function answerTo({ id, problem }: PlanRequest): PlanReply {
  try {
    const answer = planRoute(problem);
    const violations = answer.outcome === 'route' ? verifyRoute(problem, answer.route) : [];
    return { id, ok: true, answer, violations };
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

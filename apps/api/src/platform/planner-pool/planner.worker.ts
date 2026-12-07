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
  type LocalEdit,
  type PlannedRoute,
  type PlanningAnswer,
  type PlanningOptions,
  type PlanningProblem,
  type RouteViolation,
  type StopRef,
  unflattenTravelTimes,
} from '@promenade/contracts';
import {
  applyLocalEdit,
  chooseSpares,
  type EditOutcome,
  insertStop,
  planFirstOptions,
  planRoute,
} from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';

/**
 * What a run is asked for: the option the problem's number names
 * (`planRoute`), the first options of the request, each planned once
 * (`planFirstOptions`), an edit of a Route (`applyLocalEdit`, `insertStop`),
 * or the spare Places of a Route (`chooseSpares`).
 */
export type PlanAsk = 'option' | 'first-options' | 'edit' | 'spares';

/** An edit a thread applies: one of the device, or a stop the server made a candidate of the problem. */
export type ThreadEdit =
  LocalEdit | { readonly op: 'insert'; readonly stop: StopRef; readonly atIndex: number };

interface RequestBase {
  readonly id: number;
  readonly problem: PlanningProblem;
  readonly travel: FlatTravelTimes;
}

/**
 * What the pool sends to a thread: one planning problem, numbered by the pool.
 * The matrix of the problem comes apart, as one block of memory handed over
 * to the thread (`contracts`, `travel-transfer.ts`); the problem's own rows
 * are left empty.
 *
 * A plan is asked for the spare Places of each Route it gives as well — as
 * many for each Place of the Route as `sparesPerStop` says, none for 0 — so
 * that the problem crosses into a thread once (ADR-0009, point 5, as amended).
 */
export type PlanRequest =
  | (RequestBase & {
      readonly ask: 'option' | 'first-options';
      readonly sparesPerStop: number;
    })
  | (RequestBase & {
      readonly ask: 'edit';
      readonly route: PlannedRoute;
      readonly edit: ThreadEdit;
    })
  | (RequestBase & {
      readonly ask: 'spares';
      readonly route: PlannedRoute;
      readonly sparesPerStop: number;
    });

/** The planner's answer for one option, and what the verifier found in its Route. */
export interface CheckedAnswer {
  readonly answer: PlanningAnswer;
  /** Empty for a Route the verifier accepts, and when the answer holds no Route. */
  readonly violations: readonly RouteViolation[];
  /** The spare Places of its Route, as `chooseSpares` gives them; empty when none were asked for. */
  readonly spares: readonly string[];
}

/** The first options of a request, and what the verifier found in each of their Routes. */
export interface CheckedOptions {
  readonly answer: PlanningOptions;
  /**
   * For each Route of the answer, in its order, what the verifier found in it;
   * empty when the answer holds no Route.
   */
  readonly violations: readonly (readonly RouteViolation[])[];
  /** For each Route of the answer, in its order, its spare Places. */
  readonly spares: readonly (readonly string[])[];
}

/**
 * An edit as a thread applied it: the Route, the pins it left and what the
 * verifier found, each with its size (`EDT-1`) — or why it does not apply.
 */
export type ThreadEdited =
  | {
      readonly applied: true;
      readonly route: PlannedRoute;
      readonly pinnedPlaceIds: readonly string[];
      readonly violations: readonly RouteViolation[];
    }
  | Extract<EditOutcome, { readonly applied: false }>;

/** What a run gave, by what it was asked for. */
export type PlanResult =
  | ({ readonly ask: 'option' } & CheckedAnswer)
  | ({ readonly ask: 'first-options' } & CheckedOptions)
  | { readonly ask: 'edit'; readonly edited: ThreadEdited }
  | { readonly ask: 'spares'; readonly spares: readonly string[] };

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

function sparesOf(problem: PlanningProblem, route: PlannedRoute, perStop: number): string[] {
  return perStop > 0 ? chooseSpares(problem, route, perStop, verifyRoute) : [];
}

function editedOf(problem: PlanningProblem, route: PlannedRoute, edit: ThreadEdit): ThreadEdited {
  const outcome =
    edit.op === 'insert'
      ? insertStop(problem, route, edit.stop, edit.atIndex, verifyRoute)
      : applyLocalEdit(problem, route, edit, verifyRoute);
  if (!outcome.applied) return outcome;
  return {
    applied: true,
    route: outcome.route,
    pinnedPlaceIds: outcome.problem.pinnedPlaceIds,
    violations: outcome.violations,
  };
}

function resultOf(request: PlanRequest, problem: PlanningProblem): PlanResult {
  switch (request.ask) {
    case 'option': {
      const answer = planRoute(problem);
      if (answer.outcome !== 'route') return { ask: 'option', answer, violations: [], spares: [] };
      const violations = verifyRoute(problem, answer.route);
      const spares = sparesOf(problem, answer.route, request.sparesPerStop);
      return { ask: 'option', answer, violations, spares };
    }
    case 'first-options': {
      const answer = planFirstOptions(problem);
      if (answer.outcome !== 'options') {
        return { ask: 'first-options', answer, violations: [], spares: [] };
      }
      const asOption = (route: PlannedRoute) => ({ ...problem, optionNumber: route.optionNumber });
      return {
        ask: 'first-options',
        answer,
        violations: answer.routes.map((route) => verifyRoute(asOption(route), route)),
        spares: answer.routes.map((route) =>
          sparesOf(asOption(route), route, request.sparesPerStop),
        ),
      };
    }
    case 'edit':
      return { ask: 'edit', edited: editedOf(problem, request.route, request.edit) };
    case 'spares':
      return { ask: 'spares', spares: sparesOf(problem, request.route, request.sparesPerStop) };
  }
}

function answerTo(request: PlanRequest): PlanReply {
  const { id, problem, travel } = request;
  try {
    const whole: PlanningProblem = {
      ...problem,
      travel: { avoidsStairs: problem.travel.avoidsStairs, seconds: unflattenTravelTimes(travel) },
    };
    return { id, ok: true, result: resultOf(request, whole) };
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

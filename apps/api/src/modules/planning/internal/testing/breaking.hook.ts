/**
 * Test only: makes the thread of the planner pool a deliberately broken
 * planner. The real thread plans; on the way out, the Routes of the option
 * numbers named in `workerData` are broken — every leg is said to take no
 * time — and checked again by the verifier, in the thread, as the pool does.
 * What the pool hears is what it would hear of a planner with that defect.
 *
 * Rules of this file, as of the thread itself: erasable TypeScript only, and
 * nothing of the API imported.
 */
import { parentPort, workerData } from 'node:worker_threads';

import {
  type FlatTravelTimes,
  type PlannedRoute,
  type PlanningProblem,
  type RouteViolation,
  unflattenTravelTimes,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';

/** What the pool sends (`planner.worker.ts`), as far as this file reads it. */
interface Request {
  readonly id: number;
  readonly problem: PlanningProblem;
  readonly travel: FlatTravelTimes;
}

/** What the thread answers (`planner.worker.ts`), as far as this file reads and writes it. */
type Reply =
  | {
      readonly id: number;
      readonly ok: true;
      readonly result:
        | {
            readonly ask: 'option';
            readonly answer:
              | { readonly outcome: 'route'; readonly route: PlannedRoute }
              | { readonly outcome: string };
            readonly violations: readonly RouteViolation[];
            /** The spare Places of the Route, which the Route broken keeps. */
            readonly spares?: readonly string[];
          }
        | {
            readonly ask: 'first-options';
            readonly answer:
              | { readonly outcome: 'options'; readonly routes: readonly PlannedRoute[] }
              | { readonly outcome: string };
            readonly violations: readonly (readonly RouteViolation[])[];
            readonly spares?: readonly (readonly string[])[];
          };
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly failure?: { name: string; message: string; stack: null };
    };

if (parentPort === null) {
  throw new Error('breaking.hook runs in a thread of the planner pool; nothing imports it.');
}

const port = parentPort;
const broken = new Set((workerData as { readonly breakOptions: readonly number[] }).breakOptions);
const asked = new Map<number, Request>();

// Heard before the real thread hears it: this file is imported first.
port.on('message', (request: Request) => {
  asked.set(request.id, request);
});

function withoutWalking(route: PlannedRoute): PlannedRoute {
  return { ...route, legs: route.legs.map(() => ({ travelSeconds: 0 })) };
}

/** The problem the thread planned, with its matrix in its rows again. */
function wholeProblem({ problem, travel }: Request): PlanningProblem {
  return {
    ...problem,
    travel: { avoidsStairs: problem.travel.avoidsStairs, seconds: unflattenTravelTimes(travel) },
  };
}

/** The verifier must find what the test broke; where it does not, the test would pass for the wrong reason. */
const unnoticed = (id: number): Reply => ({
  id,
  ok: false,
  failure: {
    name: 'Error',
    message: 'The verifier accepted the Route the test broke.',
    stack: null,
  },
});

/** The Route broken, and what the verifier says of it; `null` where it says nothing. */
function breakRoute(
  problem: PlanningProblem,
  route: PlannedRoute,
): { route: PlannedRoute; violations: readonly RouteViolation[] } | null {
  const without = withoutWalking(route);
  const violations = verifyRoute(problem, without);
  return violations.length === 0 ? null : { route: without, violations };
}

const send = port.postMessage.bind(port);
port.postMessage = (reply: Reply): void => {
  const request = asked.get(reply.id);
  asked.delete(reply.id);
  if (request === undefined || !reply.ok) {
    send(reply);
    return;
  }
  const { result } = reply;

  if (result.ask === 'option') {
    if (!('route' in result.answer) || !broken.has(request.problem.optionNumber)) {
      send(reply);
      return;
    }
    const made = breakRoute(wholeProblem(request), result.answer.route);
    send(
      made === null
        ? unnoticed(reply.id)
        : {
            id: reply.id,
            ok: true,
            result: {
              ...result,
              answer: { outcome: 'route', route: made.route },
              violations: made.violations,
            },
          },
    );
    return;
  }

  if (
    !('routes' in result.answer) ||
    !result.answer.routes.some((route) => broken.has(route.optionNumber))
  ) {
    send(reply);
    return;
  }
  const problem = wholeProblem(request);
  const routes: PlannedRoute[] = [];
  const violations: (readonly RouteViolation[])[] = [];
  for (const [index, route] of result.answer.routes.entries()) {
    if (!broken.has(route.optionNumber)) {
      routes.push(route);
      violations.push(result.violations[index] ?? []);
      continue;
    }
    const made = breakRoute(problem, route);
    if (made === null) {
      send(unnoticed(reply.id));
      return;
    }
    routes.push(made.route);
    violations.push(made.violations);
  }
  send({
    id: reply.id,
    ok: true,
    result: { ...result, answer: { outcome: 'options', routes }, violations },
  });
};

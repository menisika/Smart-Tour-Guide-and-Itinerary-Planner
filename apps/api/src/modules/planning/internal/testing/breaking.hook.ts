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

import type {
  PlannedRoute,
  PlanningAnswer,
  PlanningProblem,
  RouteViolation,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';

interface Request {
  readonly id: number;
  readonly problem: PlanningProblem;
}

type Reply =
  | {
      readonly id: number;
      readonly ok: true;
      readonly answer: PlanningAnswer;
      readonly violations: readonly RouteViolation[];
    }
  | { readonly id: number; readonly ok: false };

if (parentPort === null) {
  throw new Error('breaking.hook runs in a thread of the planner pool; nothing imports it.');
}

const port = parentPort;
const broken = new Set((workerData as { readonly breakOptions: readonly number[] }).breakOptions);
const asked = new Map<number, PlanningProblem>();

// Heard before the real thread hears it: this file is imported first.
port.on('message', (request: Request) => {
  asked.set(request.id, request.problem);
});

function withoutWalking(route: PlannedRoute): PlannedRoute {
  return { ...route, legs: route.legs.map(() => ({ travelSeconds: 0 })) };
}

const send = port.postMessage.bind(port);
port.postMessage = (reply: Reply): void => {
  const problem = asked.get(reply.id);
  asked.delete(reply.id);

  if (
    problem === undefined ||
    !reply.ok ||
    reply.answer.outcome !== 'route' ||
    !broken.has(problem.optionNumber)
  ) {
    send(reply);
    return;
  }

  const route = withoutWalking(reply.answer.route);
  const violations = verifyRoute(problem, route);
  if (violations.length === 0) {
    // The test would pass for the wrong reason: say so instead.
    send({
      id: reply.id,
      ok: false,
      failure: {
        name: 'Error',
        message: 'The verifier accepted the Route the test broke.',
        stack: null,
      },
    });
    return;
  }
  send({ id: reply.id, ok: true, answer: { outcome: 'route', route }, violations });
};

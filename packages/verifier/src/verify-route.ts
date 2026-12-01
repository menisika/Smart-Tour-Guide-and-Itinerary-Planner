import type { PlannedRoute, PlanningProblem, RouteViolation } from '@promenade/contracts';

import { checkConstraints } from './constraints.ts';
import { recomputeSchedule } from './schedule.ts';
import { violationList } from './violations.ts';

/**
 * Lists every constraint of `problem` that `route` breaks; an empty list means
 * the Route is accepted (`RTE-6`).
 *
 * Written from the description of the problem alone. It shares no code with
 * the planner and trusts none of the times a Route states: the schedule is
 * recomputed from the stops, the problem's travel times and the Party's pace,
 * and the hard constraints are checked on the recomputed schedule.
 *
 * The list has two parts, as the contract's list of codes has:
 *
 * 1. where the Route is not a schedule of this problem, in the order of the
 *    Route — its Travel Mode and start, each stop with the leg that leads to
 *    it, the leg to the finish;
 * 2. the hard constraints it breaks — stop by stop, then the time budget, the
 *    pinned Places and the Break.
 *
 * Nothing is ever thrown and no Route is turned away: a Route edited by hand
 * (`origin: 'edited'`) is checked exactly like a planned one and gets its list
 * back (`EDT-1`). Whether a Route with violations may be shown is the caller's
 * rule — never for a planned Route, marked as such for an edited one.
 */
export function verifyRoute(
  problem: PlanningProblem,
  route: PlannedRoute,
): readonly RouteViolation[] {
  const { violations, report } = violationList();

  const schedule = recomputeSchedule(problem, route, report);
  checkConstraints(problem, schedule, report);

  return violations;
}

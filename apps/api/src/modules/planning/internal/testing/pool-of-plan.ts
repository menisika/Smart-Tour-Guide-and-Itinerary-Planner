/** Test only: a planner pool made of one function that plans an option. */
import { FIRST_OPTIONS, type PlannedRoute, type RouteViolation } from '@promenade/contracts';

import type { PlannerPool } from '../../../../platform/planner-pool/index.ts';
import type { Plan, PlanFirstOptions } from '../offer-routes.ts';

/**
 * A pool whose every run is `plan`: one option by its number, and the first
 * options as the planner gives them — each option in turn, up to the first
 * that does not exist, "nothing fits" for a first option that has no Route.
 * A test hands `plan` a refusal, a failure or a deliberately broken Route of
 * some option, and the service meets it whichever way it asks.
 */
export function poolOfPlan(plan: Plan): PlannerPool {
  const planFirstOptions: PlanFirstOptions = async (problem) => {
    const routes: PlannedRoute[] = [];
    const violations: (readonly RouteViolation[])[] = [];
    for (let optionNumber = 0; optionNumber < FIRST_OPTIONS; optionNumber += 1) {
      const checked = await plan({ ...problem, optionNumber });
      if (optionNumber === 0 && checked.answer.outcome === 'infeasible') {
        return { answer: checked.answer, violations: [] };
      }
      if (checked.answer.outcome !== 'route') break;
      routes.push(checked.answer.route);
      violations.push(checked.violations);
    }
    return { answer: { outcome: 'options', routes }, violations };
  };
  return { plan, planFirstOptions } as unknown as PlannerPool;
}

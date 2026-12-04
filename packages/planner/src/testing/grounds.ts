/**
 * Test-only: the ground of a problem and orders on it by the identifiers of
 * their stops, so that a suite of the schedule or of the search reads as the
 * Route it is about.
 */
import type { PlanningProblem } from '@promenade/contracts';

import { currentPlannerConfig } from '../config.ts';
import { preselectCandidates } from '../preselect.ts';
import { type Ground, groundOf } from '../schedule.ts';

/** The ground of a problem under the current configuration. */
export function groundFor(problem: PlanningProblem): Ground {
  return groundOf(
    problem,
    preselectCandidates(problem, currentPlannerConfig),
    currentPlannerConfig.monotony.countedOver,
  );
}

/** The identifier of the Place or the Break option at each stop of the ground. */
export function stopIds(ground: Ground): string[] {
  return ground.stops.map(({ source }) =>
    'option' in source ? source.option.breakId : source.place.placeId,
  );
}

/** The order that visits the stops with these identifiers, one after another. */
export function orderOf(ground: Ground, ids: readonly string[]): number[] {
  const known = stopIds(ground);
  return ids.map((id) => {
    const stopIndex = known.indexOf(id);
    if (stopIndex < 0) throw new Error(`The ground has no stop "${id}".`);
    return stopIndex;
  });
}

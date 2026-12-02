import type { PlaceCandidate, PlannedRoute, PlanningProblem } from '@promenade/contracts';

import type { PlannerConfig } from './config.ts';
import { byRank } from './preselect.ts';
import { placeScorer } from './score.ts';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/** The Places of a Route that the planner chose: every Place but the pinned ones. */
export function freePlaceIds(problem: PlanningProblem, route: PlannedRoute): string[] {
  const pinned = new Set(problem.pinnedPlaceIds);
  return route.stops.flatMap((stop) =>
    stop.type === 'place' && !pinned.has(stop.placeId) ? [stop.placeId] : [],
  );
}

/**
 * True when a Route is different enough from every option before it to be
 * offered beside them (`RTE-7`): with each of them it shares at most the
 * configured part of the free Places of the shorter of the two.
 *
 * Pinned Places are on every option and are not counted. A Route that chose
 * no Place itself differs from nothing, and nothing differs from it: beside
 * an option of the pinned Places alone no other is offered.
 */
export function differsEnough(
  config: PlannerConfig,
  free: readonly string[],
  earlier: readonly (readonly string[])[],
): boolean {
  if (earlier.length === 0) return true;

  const own = new Set(free);
  return earlier.every((other) => {
    const shorter = Math.min(own.size, other.length);
    const shared = other.filter((placeId) => own.has(placeId)).length;
    return shorter > 0 && shared * PERCENT <= config.options.maxSharedPercent * shorter;
  });
}

/**
 * How many of its free Places an option leaves to the options after it, when
 * nothing else bounds them: the configured part of them, rounded down.
 */
export function sharedAllowance(config: PlannerConfig, freeCount: number): number {
  return Math.trunc((freeCount * config.options.maxSharedPercent) / PERCENT);
}

/**
 * The Places an option may not hold, given the free Places of each option
 * before it: of each of them all but the `keep` it may share — the ones that
 * score highest for the option being planned, by the order of the
 * preselection —, where `keep` is the allowance of that option or `cap`,
 * whichever is less.
 *
 * `planned` is the problem as the option plans it, so the Places that stay
 * are those its own profile likes best.
 */
export function barredPlaces(
  planned: PlanningProblem,
  config: PlannerConfig,
  earlier: readonly (readonly string[])[],
  cap: number,
): Set<string> {
  const barred = new Set<string>();
  if (earlier.length === 0) return barred;

  const scoreOf = placeScorer(planned, config);
  const places = new Map<string, PlaceCandidate>();
  for (const candidate of planned.candidates) {
    if (candidate.type === 'place') places.set(candidate.placeId, candidate);
  }

  for (const free of earlier) {
    const ranked = free
      .flatMap((placeId) => {
        const place = places.get(placeId);
        return place === undefined ? [] : [{ place, score: scoreOf(place) }];
      })
      .sort(byRank);
    const keep = Math.min(cap, sharedAllowance(config, free.length));
    for (const entry of ranked.slice(keep)) barred.add(entry.place.placeId);
  }
  return barred;
}

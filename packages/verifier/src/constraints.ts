import {
  type Dealbreaker,
  dealbreakerFlags,
  dealbreakers,
  type Hours,
  latestFinishAt,
  type PlaceCandidate,
  type PlaceStop,
  type PlanningProblem,
} from '@promenade/contracts';

import type { RecomputedSchedule, RecomputedStop } from './schedule.ts';
import type { About, Report } from './violations.ts';

/**
 * The Dealbreakers that bind the Party: those of any member (`PTY-7`), each
 * once and in the order of the contract. Whose they are is not kept (`PTY-9`).
 */
function partyDealbreakers(problem: PlanningProblem): Dealbreaker[] {
  return dealbreakers.filter((dealbreaker) =>
    problem.party.members.some((member) => member.dealbreakers.includes(dealbreaker)),
  );
}

/**
 * Known hours are a hard constraint: the visit, from its first second to its
 * last, lies inside one interval. The breach is measured against the interval
 * that is nearest — the seconds by which the visit starts before it opens plus
 * those by which it ends after it closes. A Place closed for the whole horizon
 * has no interval to measure against, and its breach has no size.
 */
function checkHours(hours: Hours, visit: RecomputedStop, about: About, report: Report): void {
  if (hours.confidence === 'unknown') return;

  let least: number | null = null;
  for (const interval of hours.intervals) {
    const breach =
      Math.max(0, interval.opensAt - visit.visitStartAt) +
      Math.max(0, visit.departAt - interval.closesAt);
    if (least === null || breach < least) least = breach;
  }

  if (least === null) report('outside-opening-hours', about);
  else if (least > 0) report('outside-opening-hours', { ...about, seconds: least });
}

/** The constraints that only a Place has: its status, its flags, its warnings. */
function checkPlace(
  problem: PlanningProblem,
  binding: readonly Dealbreaker[],
  place: PlaceCandidate,
  stop: PlaceStop,
  about: About,
  report: Report,
): void {
  const inside = place.experience === 'inside';
  const temporarilyClosed = place.status === 'temporarily-closed';
  const unknownHours = place.hours.confidence === 'unknown';

  if (place.status === 'permanently-closed') report('permanently-closed', about);
  if (temporarilyClosed && inside) report('temporarily-closed-inside', about);
  if (inside && !problem.allowInside) report('inside-not-allowed', about);

  for (const dealbreaker of binding) {
    if (place.flags[dealbreakerFlags[dealbreaker]])
      report('dealbreaker', { ...about, dealbreaker });
  }

  // Unknown hours concern only a Place the Party goes inside (ADR-0029, point 8).
  const excluded = inside && unknownHours && problem.excludeUnknownHours;
  if (excluded) report('unknown-hours-excluded', about);

  // A warning is owed where it is what lets the stop stand (`RTE-13`, §4.3):
  // unknown hours that were not excluded, a temporary closure seen from outside.
  const owed =
    (inside && unknownHours && !excluded && !stop.warnings.includes('unknown-hours')) ||
    (temporarilyClosed && !inside && !stop.warnings.includes('temporarily-closed'));
  if (owed) report('warning-missing', about);
}

/**
 * Reports every hard constraint of `problem` that the schedule breaks
 * (`RTE-4`, `RTE-5`, `RTE-13`): stop by stop in the order of the Route, then
 * what concerns the Route as a whole — the time budget, the pinned Places in
 * the order they were pinned, the Break.
 *
 * A stop the problem does not know has nothing to be checked against; it was
 * reported when the schedule was recomputed.
 */
export function checkConstraints(
  problem: PlanningProblem,
  schedule: RecomputedSchedule,
  report: Report,
): void {
  const binding = partyDealbreakers(problem);
  const visited = new Set<string>();
  let hasBreak = false;

  for (const visit of schedule.stops) {
    const { candidate, stop } = visit;
    if (candidate === null) continue;
    const about = { stopIndex: visit.stopIndex, candidateId: visit.candidateId };

    if (candidate.type === 'place' && stop.type === 'place') {
      visited.add(candidate.placeId);
      checkPlace(problem, binding, candidate, stop, about, report);
    } else if (candidate.type === 'break') {
      hasBreak = true;
    }
    checkHours(candidate.hours, visit, about, report);
  }

  // The Route ends by the buffer before the budget does (`RTE-5`).
  const deadline = latestFinishAt(problem);
  if (schedule.finishAt > deadline) {
    report('over-time-budget', { seconds: schedule.finishAt - deadline });
  }

  for (const placeId of problem.pinnedPlaceIds) {
    if (!visited.has(placeId)) report('pinned-place-missing', { candidateId: placeId });
  }

  if (problem.break.required && !hasBreak) report('break-missing');
}

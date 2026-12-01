import {
  type Dealbreaker,
  dealbreakerFlags,
  dealbreakers,
  type PlaceCandidate,
  type PlanningProblem,
} from '@promenade/contracts';

/**
 * Why a Place may not be on any Route of a problem, whatever the order and
 * the times. A Dealbreaker is named without its owner (`PTY-9`).
 */
export type Exclusion =
  | { readonly reason: 'permanently-closed' }
  | { readonly reason: 'temporarily-closed-inside' }
  | { readonly reason: 'inside-not-allowed' }
  | { readonly reason: 'unknown-hours-excluded' }
  | { readonly reason: 'dealbreaker'; readonly dealbreaker: Dealbreaker }
  | { readonly reason: 'kind-not-requested' };

/**
 * The rule that leaves Places out before the search (ADR-0006, point 3). It
 * gives every reason a Place is left out for, in a fixed order, and none for a
 * Place that may be on a Route.
 *
 * - A permanently closed Place is never a stop. A temporarily closed one is
 *   not visited inside; seen from outside it stays, with its warning.
 * - A Place visited inside is left out when the request says not to go
 *   inside, and when its hours are unknown and the person excluded such
 *   Places (`RTE-13`). Neither concerns a Place seen from outside.
 * - A Dealbreaker of any member binds the whole Party (`PRF-3`).
 * - A Place of a kind left out by default — memorial plaques — is let in only
 *   when the request asks for the kind by name, or pins the Place itself
 *   (`PLC-5`). A pin lifts nothing else.
 */
export function exclusionRule(
  problem: PlanningProblem,
): (place: PlaceCandidate) => readonly Exclusion[] {
  const pinned = new Set(problem.pinnedPlaceIds);
  const requestedKinds = new Set(problem.requestedKindIds);
  // In the order of the closed list, each once, whoever brought it.
  const partyDealbreakers = dealbreakers.filter((dealbreaker) =>
    problem.party.members.some((member) => member.dealbreakers.includes(dealbreaker)),
  );

  return (place) => {
    const exclusions: Exclusion[] = [];

    if (place.status === 'permanently-closed') exclusions.push({ reason: 'permanently-closed' });
    if (place.experience === 'inside') {
      if (place.status === 'temporarily-closed') {
        exclusions.push({ reason: 'temporarily-closed-inside' });
      }
      if (!problem.allowInside) exclusions.push({ reason: 'inside-not-allowed' });
      if (problem.excludeUnknownHours && place.hours.confidence === 'unknown') {
        exclusions.push({ reason: 'unknown-hours-excluded' });
      }
    }
    for (const dealbreaker of partyDealbreakers) {
      if (place.flags[dealbreakerFlags[dealbreaker]]) {
        exclusions.push({ reason: 'dealbreaker', dealbreaker });
      }
    }
    if (place.excludedByDefault && !requestedKinds.has(place.kind) && !pinned.has(place.placeId)) {
      exclusions.push({ reason: 'kind-not-requested' });
    }

    return exclusions;
  };
}

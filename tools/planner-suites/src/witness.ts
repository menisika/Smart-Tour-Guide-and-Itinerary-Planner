/**
 * Routes of one Place, written out by hand for the verifier to judge.
 *
 * The verifier cannot say that nothing fits; it can say that something does.
 * A Route from the start to one Place and on to the finish needs no search,
 * so the suite writes every such Route itself and asks the verifier. Where it
 * accepts one, the request has a Route, and a planner that answers "nothing
 * fits" is wrong (`RTE-11`) — which is what keeps a planner that gave up on
 * every request from passing a suite that only checks the Routes it is shown.
 */
import {
  candidateNode,
  FINISH_NODE,
  partyPacePercent,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningProblem,
  secondsAtPace,
  START_NODE,
  type StopWarning,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';

/** The warnings a stop at the Place owes (`RTE-13`). */
function warningsOwedBy(place: PlaceCandidate): StopWarning[] {
  const warnings: StopWarning[] = [];
  if (place.experience === 'inside' && place.hours.confidence === 'unknown') {
    warnings.push('unknown-hours');
  }
  if (place.status === 'temporarily-closed') warnings.push('temporarily-closed');
  return warnings;
}

/**
 * Every Route start → the Place → finish: one that starts the visit on
 * arrival, and one for each opening the Party would wait for. Empty when a
 * leg has no path or the problem holds no such Place.
 */
export function routesThrough(problem: PlanningProblem, placeId: string): PlannedRoute[] {
  const index = problem.candidates.findIndex(
    (candidate) => candidate.type === 'place' && candidate.placeId === placeId,
  );
  const place = problem.candidates[index];
  if (place?.type !== 'place') return [];

  const pace = partyPacePercent(problem.party);
  const node = candidateNode(index);
  const there = problem.travel.seconds[START_NODE]?.[node] ?? null;
  const back = problem.travel.seconds[node]?.[FINISH_NODE] ?? null;
  if (there === null || back === null) return [];

  const travelThere = secondsAtPace(there, pace);
  const travelBack = secondsAtPace(back, pace);
  const visit = secondsAtPace(place.visitSeconds, pace);
  const arriveAt = problem.startAt + travelThere;

  const starts = [arriveAt];
  if (place.hours.confidence === 'known') {
    for (const interval of place.hours.intervals) {
      if (interval.opensAt > arriveAt) starts.push(interval.opensAt);
    }
  }

  return starts.map((visitStartAt) => ({
    origin: 'planner',
    travelMode: problem.travelMode,
    optionNumber: problem.optionNumber,
    character: 'classic',
    startAt: problem.startAt,
    stops: [
      {
        type: 'place',
        placeId,
        arriveAt,
        visitStartAt,
        departAt: visitStartAt + visit,
        warnings: warningsOwedBy(place),
        why: [],
      },
    ],
    legs: [{ travelSeconds: travelThere }, { travelSeconds: travelBack }],
    finishAt: visitStartAt + visit + travelBack,
  }));
}

/** True when the verifier accepts a Route of this one Place. */
export function fitsAlone(problem: PlanningProblem, placeId: string): boolean {
  return routesThrough(problem, placeId).some((route) => verifyRoute(problem, route).length === 0);
}

/**
 * The Places of which each alone makes a Route the verifier accepts, by
 * their identifiers.
 *
 * Empty for a request with a pinned Place or a Break asked for: there a Route
 * of one Place proves nothing. A Place of a kind that Routes leave out unless
 * the request asks for it (`PLC-5`) is passed over — that rule is one of
 * choosing candidates, which the verifier does not know.
 */
export function placesThatFitAlone(problem: PlanningProblem): string[] {
  if (problem.pinnedPlaceIds.length > 0 || problem.break.required) return [];

  return problem.candidates.flatMap((candidate) => {
    if (candidate.type !== 'place') return [];
    if (candidate.excludedByDefault && !problem.requestedKindIds.includes(candidate.kind)) {
      return [];
    }
    return fitsAlone(problem, candidate.placeId) ? [candidate.placeId] : [];
  });
}

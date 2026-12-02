/**
 * Test-only: the Routes of one stop, written out by hand for the verifier to
 * judge. A suite asks the verifier whether a Place fits a problem alone, and
 * so needs none of the planner's own rules to say what the planner must do.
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

/**
 * Every Route that goes from the start to the Place and on to the finish: one
 * that starts the visit on arrival, and one for each opening the Party would
 * wait for. Empty when a leg has no path or the Place is not a candidate.
 */
export function singleStopRoutes(problem: PlanningProblem, placeId: string): PlannedRoute[] {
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

/** The warnings a stop at the Place owes (`RTE-13`, specification §4.3). */
function warningsOwedBy(place: PlaceCandidate): StopWarning[] {
  const warnings: StopWarning[] = [];
  if (place.experience === 'inside' && place.hours.confidence === 'unknown') {
    warnings.push('unknown-hours');
  }
  if (place.status === 'temporarily-closed') warnings.push('temporarily-closed');
  return warnings;
}

/**
 * True when the request leaves the Place out for its kind: a kind left out by
 * default, not asked for, the Place not pinned (`PLC-5`). It is the one rule
 * of the preselection that is no constraint of a Route, so the verifier does
 * not know it.
 */
export function isLeftOutByKind(problem: PlanningProblem, place: PlaceCandidate): boolean {
  return (
    place.excludedByDefault &&
    !problem.requestedKindIds.includes(place.kind) &&
    !problem.pinnedPlaceIds.includes(place.placeId)
  );
}

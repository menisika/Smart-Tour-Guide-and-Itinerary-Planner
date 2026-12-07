import {
  candidateNode,
  FINISH_NODE,
  type Hours,
  partyPacePercent,
  type PlannedRoute,
  type PlanningCandidate,
  type PlanningProblem,
  type RouteOrigin,
  type RouteStop,
  type RouteViolation,
  secondsAtPace,
  START_NODE,
  type StopReason,
  type StopRef,
  stopKey,
} from '@promenade/contracts';

import { plannerConfigById } from '../config.ts';
import { warningsOf } from '../option.ts';
import { themeContributions } from '../score.ts';

/**
 * The verifier, as the editing code is given it: the planner may not import
 * it (ADR-0006, point 7), and every caller has it. It lists what a Route
 * breaks, each violation with its size (`EDT-1`).
 */
export type Verify = (problem: PlanningProblem, route: PlannedRoute) => readonly RouteViolation[];

/** A candidate of a problem with its node in the matrix. */
export interface Located {
  readonly candidate: PlanningCandidate;
  readonly node: number;
}

/** Kept per list of candidates: an edit changes the pins of a problem and keeps its candidates. */
const known = new WeakMap<readonly PlanningCandidate[], ReadonlyMap<string, Located>>();

/** The candidates of a problem by the key of the stop that stands at them. */
export function candidatesByKey(problem: PlanningProblem): ReadonlyMap<string, Located> {
  const cached = known.get(problem.candidates);
  if (cached !== undefined) return cached;
  const byKey = new Map<string, Located>();
  problem.candidates.forEach((candidate, index) => {
    const ref: StopRef =
      candidate.type === 'place'
        ? { type: 'place', placeId: candidate.placeId }
        : { type: 'break', breakId: candidate.breakId };
    byKey.set(stopKey(ref), { candidate, node: candidateNode(index) });
  });
  known.set(problem.candidates, byKey);
  return byKey;
}

/**
 * The earliest moment a visit of `visitSeconds` can start at a stop with
 * these hours for a Party that arrives at `arriveAt`: at once where the hours
 * are unknown, otherwise when the first interval that holds the whole visit
 * opens. Where none holds it, the arrival: the verifier then says by how much
 * the visit misses the hours.
 */
function visitStartOf(hours: Hours, arriveAt: number, visitSeconds: number): number {
  if (hours.confidence === 'unknown') return arriveAt;
  let earliest: number | null = null;
  for (const interval of hours.intervals) {
    const start = Math.max(arriveAt, interval.opensAt);
    if (start + visitSeconds > interval.closesAt) continue;
    if (earliest === null || start < earliest) earliest = start;
  }
  return earliest ?? arriveAt;
}

/** Why a Place is on a Route it was put on by an edit: the themes it adds for the Party. */
function reasonsOfAdded(problem: PlanningProblem, candidate: PlanningCandidate): StopReason[] {
  if (candidate.type !== 'place') return [];
  const config = plannerConfigById(problem.versions.plannerConfigId);
  if (config === undefined) return [];
  return themeContributions(problem.party, candidate, config)
    .filter((theme) => theme.contribution > 0)
    .slice(0, config.reasons.themes);
}

/** The reasons of a stop that was on the Route before, with the pin as it now stands. */
function reasonsKept(reasons: readonly StopReason[], pinned: boolean): StopReason[] {
  const rest = reasons.filter((reason) => reason.feature !== 'pinned');
  return pinned ? [{ feature: 'pinned' }, ...rest] : rest;
}

/**
 * A Route over the stops given, in their order, timed as the planner times
 * one (ADR-0006): the Party leaves the start at its time, walks every leg at
 * its pace, waits where a stop is not open yet, stays for the visit and
 * reaches the finish. A leg the matrix has no time for is counted as none —
 * the verifier says there is no path.
 *
 * What a stop says of itself is carried from `base`, where the stop was: its
 * reasons, with `pinned` first exactly when the problem pins it now. A stop
 * the edit put on the Route gets the themes it adds for the Party. Every
 * stop gets the warnings the planner gives (`RTE-13`).
 *
 * Every stop must be a candidate of the problem; the caller has made sure.
 */
export function retimedRoute(
  problem: PlanningProblem,
  stops: readonly StopRef[],
  base: PlannedRoute,
  origin: RouteOrigin,
): PlannedRoute {
  const pace = partyPacePercent(problem.party);
  const byKey = candidatesByKey(problem);
  const pinned = new Set(problem.pinnedPlaceIds);
  const before = new Map(
    base.stops.map((stop): [string, RouteStop] => [
      stop.type === 'place' ? `place:${stop.placeId}` : `break:${stop.breakId}`,
      stop,
    ]),
  );
  const legSeconds = (from: number, to: number): number => {
    const seconds = problem.travel.seconds[from]?.[to] ?? null;
    return seconds === null ? 0 : secondsAtPace(seconds, pace);
  };

  const timed: RouteStop[] = [];
  const legs: { travelSeconds: number }[] = [];
  let at = problem.startAt;
  let node = START_NODE;

  for (const ref of stops) {
    const key = stopKey(ref);
    const located = byKey.get(key);
    if (located === undefined) throw new Error(`The problem has no candidate for "${key}".`);
    const { candidate } = located;

    const travelSeconds = legSeconds(node, located.node);
    const arriveAt = at + travelSeconds;
    // Pace stretches a visit; a Break is as long as it is (`PRF-4`).
    const visitSeconds =
      candidate.type === 'place'
        ? secondsAtPace(candidate.visitSeconds, pace)
        : candidate.visitSeconds;
    const visitStartAt = visitStartOf(candidate.hours, arriveAt, visitSeconds);
    const departAt = visitStartAt + visitSeconds;
    const times = { arriveAt, visitStartAt, departAt };

    if (candidate.type === 'break') {
      timed.push({ type: 'break', breakId: candidate.breakId, ...times });
    } else {
      const previous = before.get(key);
      const isPinned = pinned.has(candidate.placeId);
      const why =
        previous?.type === 'place'
          ? reasonsKept(previous.why, isPinned)
          : reasonsKept(reasonsOfAdded(problem, candidate), isPinned);
      timed.push({
        type: 'place',
        placeId: candidate.placeId,
        ...times,
        warnings: warningsOf(candidate),
        why,
      });
    }
    legs.push({ travelSeconds });
    at = departAt;
    node = located.node;
  }

  const lastLeg = legSeconds(node, FINISH_NODE);
  legs.push({ travelSeconds: lastLeg });

  return {
    origin,
    travelMode: problem.travelMode,
    optionNumber: base.optionNumber,
    character: base.character,
    startAt: problem.startAt,
    stops: timed,
    legs,
    finishAt: at + lastLeg,
  };
}

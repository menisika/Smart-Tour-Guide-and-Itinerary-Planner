import {
  candidateId,
  candidateNode,
  FINISH_NODE,
  partyPacePercent,
  type PlannedRoute,
  type PlanningCandidate,
  type PlanningProblem,
  type RouteStop,
  secondsAtPace,
  START_NODE,
  stopCandidateId,
} from '@promenade/contracts';

import type { About, Report } from './violations.ts';

/** One stop of the Route with the times the verifier computed for it. */
export interface RecomputedStop {
  readonly stopIndex: number;
  readonly stop: RouteStop;
  readonly candidateId: string;
  /** The candidate of the problem the stop stands at; `null` when the problem has none. */
  readonly candidate: PlanningCandidate | null;
  /** When the visit starts and ends, by the verifier's own count. */
  readonly visitStartAt: number;
  readonly departAt: number;
}

/** The schedule of a Route as the verifier computed it. */
export interface RecomputedSchedule {
  readonly stops: readonly RecomputedStop[];
  /** When the Party reaches the finish. */
  readonly finishAt: number;
}

interface Known {
  readonly candidate: PlanningCandidate;
  readonly node: number;
}

/** A Place and a Break option are told apart even if a caller reused an identifier. */
function keyOf(type: 'place' | 'break', id: string): string {
  return `${type}:${id}`;
}

/**
 * Recomputes the schedule of `route` from its stops, the travel times of the
 * problem and the pace of the Party, and reports wherever the Route is not a
 * schedule of this problem: an unknown or repeated stop, a missing path, a
 * time that is not the problem's, an instant that does not follow.
 *
 * Two counts run side by side. The Route's own account is checked step by
 * step, each step against the one the Route stated before it, so that one
 * wrong number is reported once and not at every stop after it. The verifier's
 * account starts at the problem's start and uses only the problem's times; it
 * is the one returned, and the one the hard constraints are checked on. For a
 * Route without a violation of this group the two are the same.
 *
 * The only time the verifier takes from the Route is the start of a visit,
 * which is the Route's to choose — a Party may wait for a Place to open — and
 * even that never earlier than its own arrival. Where the problem cannot give
 * a time — no path, a stop it does not know — the stated one stands in, and
 * the violation that says so is already in the list.
 */
export function recomputeSchedule(
  problem: PlanningProblem,
  route: PlannedRoute,
  report: Report,
): RecomputedSchedule {
  const pace = partyPacePercent(problem.party);

  const known = new Map<string, Known>();
  problem.candidates.forEach((candidate, index) => {
    known.set(keyOf(candidate.type, candidateId(candidate)), {
      candidate,
      node: candidateNode(index),
    });
  });

  if (route.travelMode !== problem.travelMode) report('travel-mode-mismatch');
  if (route.startAt !== problem.startAt) {
    report('schedule-mismatch', { seconds: Math.abs(route.startAt - problem.startAt) });
  }

  /**
   * Checks the leg at `legIndex` and returns the seconds the Route states for
   * it and the seconds it takes. A leg from or to a stop the problem does not
   * know cannot be checked.
   */
  const followLeg = (
    legIndex: number,
    from: number | null,
    to: number | null,
    about: About,
  ): { readonly stated: number; readonly taken: number } => {
    const stated = route.legs[legIndex]?.travelSeconds ?? 0;
    if (from === null || to === null) return { stated, taken: stated };

    const stored = problem.travel.seconds[from]?.[to];
    if (stored === undefined || stored === null) {
      report('no-path', about);
      return { stated, taken: stated };
    }

    const taken = secondsAtPace(stored, pace);
    if (stated !== taken) {
      report('leg-time-mismatch', { ...about, seconds: Math.abs(stated - taken) });
    }
    return { stated, taken };
  };

  const stops: RecomputedStop[] = [];
  const seen = new Set<string>();
  let node: number | null = START_NODE;
  /** Where the Route's own account stands. */
  let statedAt = route.startAt;
  /** Where the verifier's account stands. */
  let at = problem.startAt;

  route.stops.forEach((stop, stopIndex) => {
    const id = stopCandidateId(stop);
    const about = { stopIndex, candidateId: id };
    const key = keyOf(stop.type, id);
    const match = known.get(key);

    if (match === undefined) report('unknown-stop', about);
    if (seen.has(key)) report('duplicate-stop', about);
    seen.add(key);

    const leg = followLeg(stopIndex, node, match?.node ?? null, about);

    const statedArrival = statedAt + leg.stated;
    if (stop.arriveAt !== statedArrival) {
      report('schedule-mismatch', {
        ...about,
        seconds: Math.abs(stop.arriveAt - statedArrival),
      });
    }
    if (stop.visitStartAt < stop.arriveAt) {
      report('schedule-mismatch', { ...about, seconds: stop.arriveAt - stop.visitStartAt });
    }

    const statedVisit = stop.departAt - stop.visitStartAt;
    let visit = Math.max(0, statedVisit);
    if (match !== undefined) {
      // Pace stretches a visit; a Break is as long as it is (`PRF-4`).
      visit =
        match.candidate.type === 'place'
          ? secondsAtPace(match.candidate.visitSeconds, pace)
          : match.candidate.visitSeconds;
      if (statedVisit !== visit) {
        report('visit-time-mismatch', { ...about, seconds: Math.abs(statedVisit - visit) });
      }
    }

    const visitStartAt = Math.max(at + leg.taken, stop.visitStartAt);
    const departAt = visitStartAt + visit;
    stops.push({
      stopIndex,
      stop,
      candidateId: id,
      candidate: match?.candidate ?? null,
      visitStartAt,
      departAt,
    });

    node = match?.node ?? null;
    statedAt = stop.departAt;
    at = departAt;
  });

  const last = followLeg(route.stops.length, node, FINISH_NODE, {});
  const statedFinish = statedAt + last.stated;
  if (route.finishAt !== statedFinish) {
    report('schedule-mismatch', { seconds: Math.abs(route.finishAt - statedFinish) });
  }

  return { stops, finishAt: at + last.taken };
}

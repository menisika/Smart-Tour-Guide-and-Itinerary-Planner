import {
  candidateNode,
  FINISH_NODE,
  type Hours,
  latestFinishAt,
  NORMAL_PACE_PERCENT,
  partyPacePercent,
  type PlanningProblem,
  secondsAtPace,
  START_NODE,
} from '@promenade/contracts';

import type { PlannerConfig } from './config.ts';
import type { PreselectedBreak, PreselectedPlace, Preselection } from './preselect.ts';

/**
 * What stands for "there is none" among instants and durations, which are
 * never negative: no path, no moment at which a visit can start.
 */
export const NONE = -1;

/** The start and the finish among the points of a {@link Ground}. */
export const START_POINT = 0;
export const FINISH_POINT = 1;
/** The point of the stop at `stopIndex`. */
export function stopPoint(stopIndex: number): number {
  return stopIndex + 2;
}

/** A Place or a Break option the search may put on the Route, with its times at the pace of the Party. */
export interface GroundStop {
  readonly source: PreselectedPlace | PreselectedBreak;
  readonly isBreak: boolean;
  /** True for a pinned Place: it is on every Route (`EDT-3`). */
  readonly pinned: boolean;
  /** What the stop adds to the objective: the worth of a Place for the request, nothing for a Break. */
  readonly worth: number;
  /**
   * What a run of the stop is made of, as a number, the same for the same
   * kind — or category, as the configuration counts monotony over —;
   * {@link NONE} for a stop that is never part of a run: a Break, and a Place
   * of a kind the request asks for (`RTE-15`).
   */
  readonly runKind: number;
  /**
   * The walk from the start to the stop at normal pace, in seconds, as the
   * matrix of the problem has it; {@link NONE} where there is no path. A
   * Place close enough to the start may not open the Route.
   */
  readonly walkFromStart: number;
  /** The time of the visit: stretched by pace for a Place, as it is for a Break (`PRF-4`). */
  readonly visitSeconds: number;
  /** True when the hours are unknown: a visit may start at any moment. */
  readonly alwaysOpen: boolean;
  /** The known opening intervals, side by side: from `opensAt[i]` until `closesAt[i]`. */
  readonly opensAt: readonly number[];
  readonly closesAt: readonly number[];
}

/**
 * What an order of stops is scheduled on: the problem reduced to its
 * preselection, with every time already at the pace of the Party.
 *
 * The stops are the preselected Places in their rank, then the Break options
 * by identifier — an order that depends on what the problem holds and never on
 * how it lists it. The rank is by worth first, so the worth of the Places
 * never rises along the list, which the search relies on. An order is a list
 * of positions in `stops`.
 */
export interface Ground {
  readonly startAt: number;
  /** The instant by which the Route reaches the finish: the budget less the buffer (`RTE-5`). */
  readonly deadline: number;
  readonly stops: readonly GroundStop[];
  /** How many of the stops are Places; the Break options follow them. */
  readonly placeCount: number;
  /** The number of points: the start, the finish and the stops. */
  readonly size: number;
  /** Travel seconds from point `a` to point `b` at `a * size + b`; {@link NONE} where there is no path. */
  readonly travel: Int32Array;
}

function intervalsOf(hours: Hours): Pick<GroundStop, 'alwaysOpen' | 'closesAt' | 'opensAt'> {
  if (hours.confidence === 'unknown') return { alwaysOpen: true, opensAt: [], closesAt: [] };
  return {
    alwaysOpen: false,
    opensAt: hours.intervals.map((interval) => interval.opensAt),
    closesAt: hours.intervals.map((interval) => interval.closesAt),
  };
}

/**
 * Lays the ground of a problem for its preselection. A run of monotony is
 * made of Places of one kind, or of one category where `runsOver` says so —
 * a Place without a category standing for its kind.
 */
export function groundOf(
  problem: PlanningProblem,
  preselection: Preselection,
  runsOver: PlannerConfig['monotony']['countedOver'] = 'kind',
): Ground {
  const pace = partyPacePercent(problem.party);
  const requestedKinds = new Set(problem.requestedKindIds);
  const runNumbers = new Map<string, number>();
  const fromStart = (candidateIndex: number): number =>
    problem.travel.seconds[START_NODE]?.[candidateNode(candidateIndex)] ?? NONE;

  const stops: GroundStop[] = [];
  const nodes: number[] = [START_NODE, FINISH_NODE];

  for (const entry of preselection.places) {
    const { place } = entry;
    let runKind = NONE;
    if (!requestedKinds.has(place.kind)) {
      // A category and a kind of the same name are not one run.
      const run =
        runsOver === 'category' && place.category !== undefined
          ? `category ${place.category}`
          : `kind ${place.kind}`;
      runKind = runNumbers.get(run) ?? runNumbers.size;
      runNumbers.set(run, runKind);
    }

    stops.push({
      source: entry,
      isBreak: false,
      pinned: entry.pinned,
      worth: entry.score.worth,
      runKind,
      walkFromStart: fromStart(entry.candidateIndex),
      visitSeconds: secondsAtPace(place.visitSeconds, pace),
      ...intervalsOf(place.hours),
    });
    nodes.push(candidateNode(entry.candidateIndex));
  }
  for (const entry of preselection.breaks) {
    stops.push({
      source: entry,
      isBreak: true,
      pinned: false,
      worth: 0,
      runKind: NONE,
      walkFromStart: fromStart(entry.candidateIndex),
      visitSeconds: entry.option.visitSeconds,
      ...intervalsOf(entry.option.hours),
    });
    nodes.push(candidateNode(entry.candidateIndex));
  }

  // Written into a block of its size: with every Break option of a long
  // Outing in the first city, the ground has millions of legs.
  const size = nodes.length;
  const travel = new Int32Array(size * size);
  const atPace = pace !== NORMAL_PACE_PERCENT;
  nodes.forEach((from, fromPoint) => {
    const row = problem.travel.seconds[from];
    const first = fromPoint * size;
    nodes.forEach((to, toPoint) => {
      const seconds = row?.[to] ?? null;
      travel[first + toPoint] =
        seconds === null ? NONE : atPace ? secondsAtPace(seconds, pace) : seconds;
    });
  });

  return {
    startAt: problem.startAt,
    deadline: latestFinishAt(problem),
    stops,
    placeCount: preselection.places.length,
    size,
    travel,
  };
}

/** Travel seconds between two points of the ground, or {@link NONE}. */
export function travelBetween(ground: Ground, from: number, to: number): number {
  return ground.travel[from * ground.size + to] ?? NONE;
}

/**
 * The earliest moment a visit can start for a Party that arrives at
 * `arriveAt`: at once when the stop is open for the whole visit, otherwise
 * when the first interval that can hold the visit opens. {@link NONE} when no
 * interval holds it any more.
 *
 * A later arrival never gives an earlier start, which is what lets an order
 * be scheduled stop by stop, each as early as it can be.
 */
export function earliestVisitStart(stop: GroundStop, arriveAt: number): number {
  if (stop.alwaysOpen) return arriveAt;

  let earliest = NONE;
  for (let index = 0; index < stop.opensAt.length; index += 1) {
    const start = Math.max(arriveAt, stop.opensAt[index] ?? 0);
    if (start + stop.visitSeconds > (stop.closesAt[index] ?? 0)) continue;
    if (earliest === NONE || start < earliest) earliest = start;
  }
  return earliest;
}

/**
 * The latest moment a visit can start and still end by `departBy`, inside one
 * opening interval. {@link NONE} when it cannot.
 */
export function latestVisitStart(stop: GroundStop, departBy: number): number {
  if (stop.alwaysOpen) return Math.max(NONE, departBy - stop.visitSeconds);

  let latest = NONE;
  for (let index = 0; index < stop.opensAt.length; index += 1) {
    const start = Math.min(departBy, stop.closesAt[index] ?? 0) - stop.visitSeconds;
    if (start < (stop.opensAt[index] ?? 0)) continue;
    if (start > latest) latest = start;
  }
  return latest;
}

/** One stop of an order with its times. */
export interface TimedStop {
  readonly stopIndex: number;
  /** The leg that leads to the stop. */
  readonly travelSeconds: number;
  readonly arriveAt: number;
  /** Later than the arrival when the Party waits for the stop to open. */
  readonly visitStartAt: number;
  readonly departAt: number;
}

/** An order of stops as a schedule. */
export interface Timetable {
  readonly stops: readonly TimedStop[];
  /** The leg from the last stop — or from the start — to the finish. */
  readonly lastLegSeconds: number;
  readonly finishAt: number;
}

/**
 * Schedules an order: the Party leaves the start at its time, walks each leg
 * at its pace, waits where a stop is not open yet, stays for the visit and
 * reaches the finish. Every visit starts as early as it can, which no other
 * schedule of the same order can beat at any stop.
 *
 * `null` when the order is not a Route: a leg has no path, a visit fits no
 * opening interval, or the finish is reached after the budget less the buffer.
 */
export function timetableOf(ground: Ground, order: readonly number[]): Timetable | null {
  const stops: TimedStop[] = [];
  let at = ground.startAt;
  let point = START_POINT;

  for (const stopIndex of order) {
    const stop = ground.stops[stopIndex];
    const travelSeconds = travelBetween(ground, point, stopPoint(stopIndex));
    if (stop === undefined || travelSeconds === NONE) return null;

    const arriveAt = at + travelSeconds;
    const visitStartAt = earliestVisitStart(stop, arriveAt);
    if (visitStartAt === NONE) return null;

    at = visitStartAt + stop.visitSeconds;
    point = stopPoint(stopIndex);
    stops.push({ stopIndex, travelSeconds, arriveAt, visitStartAt, departAt: at });
  }

  const lastLegSeconds = travelBetween(ground, point, FINISH_POINT);
  if (lastLegSeconds === NONE || at + lastLegSeconds > ground.deadline) return null;

  return { stops, lastLegSeconds, finishAt: at + lastLegSeconds };
}

/**
 * When the Party reaches the finish by this order, or {@link NONE} when the
 * order is not a Route. The same count as {@link timetableOf}, without the
 * table: the search asks this of every order it tries.
 */
export function finishAtOf(ground: Ground, order: readonly number[]): number {
  let at = ground.startAt;
  let point = START_POINT;

  for (const stopIndex of order) {
    const stop = ground.stops[stopIndex];
    const travelSeconds = travelBetween(ground, point, stopPoint(stopIndex));
    if (stop === undefined || travelSeconds === NONE) return NONE;

    const visitStartAt = earliestVisitStart(stop, at + travelSeconds);
    if (visitStartAt === NONE) return NONE;

    at = visitStartAt + stop.visitSeconds;
    point = stopPoint(stopIndex);
  }

  const lastLegSeconds = travelBetween(ground, point, FINISH_POINT);
  return lastLegSeconds === NONE || at + lastLegSeconds > ground.deadline
    ? NONE
    : at + lastLegSeconds;
}

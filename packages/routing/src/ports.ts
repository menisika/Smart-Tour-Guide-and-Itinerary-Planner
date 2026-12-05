/**
 * The two ports of ADR-0009, point 1 — travel times and paths — with the
 * Travel Mode as a parameter of every question (`NFR-37`).
 *
 * Neither takes a coordinate. A point is a Place of the city version, by its
 * index, or a node of the city's graph: the position of a person, a point
 * picked on the map or a Custom Place is turned into a node outside this
 * package, by whoever holds the coordinates of the nodes.
 *
 * Every time is whole seconds at **normal pace**; {@link timeAtPace} applies a
 * pace.
 */
import { secondsAtPace, type TravelMode, type TravelTimes } from '@promenade/contracts';

/** Where a walk starts or ends. */
export type Endpoint =
  | { readonly type: 'place'; readonly place: number }
  | { readonly type: 'node'; readonly node: number };

/** The port has no data for the Travel Mode asked for: nothing is answered in its place. */
export interface ModeNotAvailable {
  readonly outcome: 'mode-not-available';
  readonly travelMode: TravelMode;
}

/** There is no walk between the two points within the walking cut-off of the city. */
export interface NoPath {
  readonly outcome: 'no-path';
}

export type TravelTimeResult =
  { readonly outcome: 'time'; readonly seconds: number } | NoPath | ModeNotAvailable;

export type ProblemTravelTimesResult =
  { readonly outcome: 'matrix'; readonly travel: TravelTimes } | ModeNotAvailable;

export type PathResult =
  | {
      readonly outcome: 'path';
      readonly seconds: number;
      /** The nodes of the graph on the way, from the first to the last, both included. */
      readonly nodes: readonly number[];
    }
  | NoPath
  | ModeNotAvailable;

interface Way {
  readonly travelMode: TravelMode;
  /** True for the "no stairs" Dealbreaker (`PRF-3`): no stairs on the way. */
  readonly avoidStairs: boolean;
}

export interface PairQuery extends Way {
  readonly from: Endpoint;
  readonly to: Endpoint;
}

/** A walk whose path is asked for. */
export interface PathQuery extends PairQuery {
  /**
   * How far the path is searched for, in seconds at normal pace, when that is
   * farther than the walking cut-off: the walk of the whole budget of an
   * Outing, whose legs from its start and to its finish may go as far
   * (`startToFinishLimitSeconds`). Within the cut-off the path is the same
   * either way.
   */
  readonly farthestSeconds?: number;
}

export interface ProblemNodesQuery extends Way {
  readonly start: Endpoint;
  readonly finish: Endpoint;
  /** Where each candidate of the problem is, in the order of its candidates. */
  readonly candidates: readonly Endpoint[];
  /**
   * How far the walk between the start and the finish is searched for when
   * the walking cut-off does not reach it: the walk of the whole budget, in
   * seconds at normal pace. Left out, the cut-off bounds it as it bounds the
   * rest — and an Outing whose ends lie farther apart than the cut-off would
   * have no path whatever its budget.
   */
  readonly startToFinishLimitSeconds?: number;
  /**
   * When true, and the cut-off does not reach the finish from the start, the
   * walks from the start to every point and from every point to the finish go
   * as far as `startToFinishLimitSeconds` as well. Few points or none then lie
   * within the cut-off of both ends, and a Route between them is built from a
   * stop that has a time from the start and a time on to the finish.
   */
  readonly endsAsFarAsTheLimit?: boolean;
}

export interface TravelTimesPort {
  /**
   * The time of one walk. Between two Places it is read from the sparse
   * matrix; from or to a node it is searched for, as far as the walking
   * cut-off of the matrix and no farther — so that a point answers the same
   * whether it is given as a Place or as the node the Place stands at.
   */
  between(query: PairQuery): TravelTimeResult;

  /**
   * The travel times of a planning problem: among its start (index 0), its
   * finish (index 1) and its candidates (index 2 onward), with `null` for "no
   * path" and a zero diagonal. Pairs of Places come from the sparse matrix;
   * the rest is searched for from the points that are nodes — as a rule the
   * start and the finish — with the same cut-off, except the walk between the
   * start and the finish, which goes as far as `startToFinishLimitSeconds`,
   * and, where `endsAsFarAsTheLimit` asks so, the walks from the start and to
   * the finish.
   */
  amongProblemNodes(query: ProblemNodesQuery): ProblemTravelTimesResult;
}

export interface PathsPort {
  /**
   * The walk from one point to another as nodes of the graph, with its time.
   * It is searched for with the walking cut-off of the city, as the times are,
   * or as far as `farthestSeconds` where that is farther.
   */
  path(query: PathQuery): PathResult;
}

/**
 * A time at the pace of a Party (`PRF-4`), by the one rounding rule the
 * planner and the verifier share — `secondsAtPace` of the contracts. "No path"
 * and "mode not available" stay what they are.
 */
export function timeAtPace(result: TravelTimeResult, pacePercent: number): TravelTimeResult {
  if (result.outcome !== 'time') return result;
  return { outcome: 'time', seconds: secondsAtPace(result.seconds, pacePercent) };
}

/**
 * The two ports over the data of one city version: its graph and its sparse
 * matrix, of one Travel Mode.
 */
import { candidateNode, FINISH_NODE, START_NODE, type TravelMode } from '@promenade/contracts';

import { type PedestrianGraph, reverseGraph } from './graph.ts';
import type {
  Endpoint,
  ModeNotAvailable,
  PathsPort,
  ProblemNodesQuery,
  TravelTimesPort,
} from './ports.ts';
import { PathSearch, type SearchOptions } from './search.ts';
import { forEachStoredPair, type SparseMatrix, storedSeconds } from './sparse-matrix.ts';

export interface Routing {
  readonly travelTimes: TravelTimesPort;
  readonly paths: PathsPort;
}

function isIndexBelow(value: number, count: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < count;
}

/**
 * Serves the Travel Mode the graph and the matrix were built for; a question
 * about any other gets "mode not available". Before S4 the data is of the walk
 * alone, so `bicycle` and `car` are answered that way.
 *
 * The searchers are created when first needed and reused; the graph turned
 * round — for walks towards a node — is built when first needed too. The
 * result holds them, so it belongs to one thread.
 */
export function createRouting(city: {
  readonly graph: PedestrianGraph;
  readonly matrix: SparseMatrix;
}): Routing {
  const { graph, matrix } = city;
  if (graph.travelMode !== matrix.travelMode) {
    throw new RangeError(
      `The graph is of the Travel Mode ${graph.travelMode} and the matrix of ${matrix.travelMode}.`,
    );
  }
  for (let place = 0; place < matrix.placeCount; place += 1) {
    if ((matrix.placeNode[place] ?? graph.nodeCount) >= graph.nodeCount) {
      throw new RangeError(
        `Place ${place} of the matrix stands at a node the graph of ${graph.nodeCount} nodes does not have.`,
      );
    }
  }

  let forward: PathSearch | null = null;
  let backward: PathSearch | null = null;
  /** Searches along the streets: times and paths **from** a node. */
  const searchFrom = (node: number, options: SearchOptions): PathSearch => {
    forward ??= new PathSearch(graph);
    forward.run(node, options);
    return forward;
  };
  /** Searches against the streets: times **towards** a node. */
  const searchTowards = (node: number, options: SearchOptions): PathSearch => {
    backward ??= new PathSearch(reverseGraph(graph));
    backward.run(node, options);
    return backward;
  };

  const notAvailable = (travelMode: TravelMode): ModeNotAvailable | null =>
    travelMode === graph.travelMode ? null : { outcome: 'mode-not-available', travelMode };

  /** The node a point is at; a point that is not of this city is a mistake of the caller. */
  const nodeOf = (point: Endpoint): number => {
    if (point.type === 'node') {
      if (!isIndexBelow(point.node, graph.nodeCount)) {
        throw new RangeError(`${point.node} is no node of a graph of ${graph.nodeCount} nodes.`);
      }
      return point.node;
    }
    if (!isIndexBelow(point.place, matrix.placeCount)) {
      throw new RangeError(
        `${point.place} is no Place of a matrix of ${matrix.placeCount} Places.`,
      );
    }
    return matrix.placeNode[point.place] ?? 0;
  };

  const within = (avoidStairs: boolean, until: number | null): SearchOptions => ({
    avoidStairs,
    cutOffSeconds: matrix.cutOffSeconds,
    until,
  });

  const amongProblemNodes = (query: ProblemNodesQuery): (number | null)[][] => {
    const points: Endpoint[] = [];
    points[START_NODE] = query.start;
    points[FINISH_NODE] = query.finish;
    query.candidates.forEach((candidate, index) => {
      points[candidateNode(index)] = candidate;
    });
    const nodes = points.map(nodeOf);
    const size = points.length;
    // Rows of their full length from the start: a request of the first city
    // has thousands of points, and the matrix is filled in place.
    const seconds: (number | null)[][] = [];
    for (let row = 0; row < size; row += 1) seconds.push(Array<number | null>(size).fill(null));
    const set = (from: number, to: number, time: number | null): void => {
      const row = seconds[from];
      if (row !== undefined) row[to] = time;
    };
    const everywhere = within(query.avoidStairs, null);

    // The points at each Place: a Place may stand in a problem more than once,
    // as a Place and as the Place of a Break.
    const pointsAt = new Map<number, number[]>();
    points.forEach((point, index) => {
      if (point.type !== 'place') return;
      const at = pointsAt.get(point.place);
      if (at === undefined) pointsAt.set(point.place, [index]);
      else at.push(index);
    });

    points.forEach((point, index) => {
      if (point.type === 'place') {
        // From a Place to itself the time is zero; to another, what the
        // matrix stores, read along the pairs of the Place.
        for (const same of pointsAt.get(point.place) ?? []) set(index, same, 0);
        forEachStoredPair(matrix, point.place, query.avoidStairs, (toPlace, time) => {
          for (const other of pointsAt.get(toPlace) ?? []) set(index, other, time);
        });
        return;
      }

      // A point that is a node: one search for the walks from it, one for the walks to it.
      const from = searchFrom(point.node, everywhere);
      nodes.forEach((node, otherIndex) => {
        set(index, otherIndex, from.secondsTo(node));
      });
      const towards = searchTowards(point.node, everywhere);
      nodes.forEach((node, otherIndex) => {
        set(otherIndex, index, towards.secondsTo(node));
      });
    });

    // The walk between the start and the finish is not cut off at the walking
    // cut-off: an Outing may end far from where it began. It is searched for
    // only when the cut-off did not reach it, and no farther than the budget.
    const limit = query.startToFinishLimitSeconds;
    const startNode = nodes[START_NODE];
    const finishNode = nodes[FINISH_NODE];
    if (
      query.endsAsFarAsTheLimit === true &&
      limit !== undefined &&
      limit > matrix.cutOffSeconds &&
      seconds[START_NODE]?.[FINISH_NODE] === null &&
      startNode !== undefined &&
      finishNode !== undefined
    ) {
      // So are the walks from the start to every point and from every point to
      // the finish, where the caller asks (S1.1-12). Within the cut-off the
      // times are the same; only those beyond it are added.
      const farther = { avoidStairs: query.avoidStairs, cutOffSeconds: limit, until: null };
      const from = searchFrom(startNode, farther);
      nodes.forEach((node, otherIndex) => {
        set(START_NODE, otherIndex, from.secondsTo(node));
      });
      const towards = searchTowards(finishNode, farther);
      nodes.forEach((node, otherIndex) => {
        set(otherIndex, FINISH_NODE, towards.secondsTo(node));
      });
    }
    if (limit !== undefined && limit > matrix.cutOffSeconds) {
      for (const [from, to] of [
        [START_NODE, FINISH_NODE],
        [FINISH_NODE, START_NODE],
      ] as const) {
        const [fromNode, toNode] = [nodes[from], nodes[to]];
        if (seconds[from]?.[to] !== null || fromNode === undefined || toNode === undefined) {
          continue;
        }
        const search = searchFrom(fromNode, {
          avoidStairs: query.avoidStairs,
          cutOffSeconds: limit,
          until: toNode,
        });
        set(from, to, search.secondsTo(toNode));
      }
    }

    // A point takes no time to reach from itself, wherever the streets lead.
    points.forEach((_, index) => {
      set(index, index, 0);
    });
    return seconds;
  };

  return {
    travelTimes: {
      between(query) {
        const refusal = notAvailable(query.travelMode);
        if (refusal !== null) return refusal;

        const { from, to, avoidStairs } = query;
        const [fromNode, toNode] = [nodeOf(from), nodeOf(to)];
        const seconds =
          from.type === 'place' && to.type === 'place'
            ? storedSeconds(matrix, from.place, to.place, avoidStairs)
            : searchFrom(fromNode, within(avoidStairs, toNode)).secondsTo(toNode);

        return seconds === null ? { outcome: 'no-path' } : { outcome: 'time', seconds };
      },

      amongProblemNodes(query) {
        const refusal = notAvailable(query.travelMode);
        if (refusal !== null) return refusal;

        return {
          outcome: 'matrix',
          travel: { avoidsStairs: query.avoidStairs, seconds: amongProblemNodes(query) },
        };
      },
    },

    paths: {
      path(query) {
        const refusal = notAvailable(query.travelMode);
        if (refusal !== null) return refusal;

        const [fromNode, toNode] = [nodeOf(query.from), nodeOf(query.to)];
        const farthest = Math.max(matrix.cutOffSeconds, query.farthestSeconds ?? 0);
        const search = searchFrom(fromNode, {
          avoidStairs: query.avoidStairs,
          cutOffSeconds: farthest,
          until: toNode,
        });
        const seconds = search.secondsTo(toNode);
        const nodes = search.pathTo(toNode);

        return seconds === null || nodes === null
          ? { outcome: 'no-path' }
          : { outcome: 'path', seconds, nodes };
      },
    },
  };
}

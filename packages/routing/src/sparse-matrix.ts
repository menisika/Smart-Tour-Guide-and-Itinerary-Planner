/**
 * Walking times between the Places of a city, computed in advance and stored
 * sparsely (ADR-0009, point 4): a pair farther apart than the walking cut-off
 * is left out, and a pair that is not stored is "no path" — never guessed and
 * never free.
 *
 * A Place is known here by its index: the order of the Places in the city
 * version, which carries their identifiers.
 */
import type { TravelMode } from '@promenade/contracts';

import { type PedestrianGraph, STAIRS_FLAG } from './graph.ts';
import { PathSearch } from './search.ts';

/** What `secondsNoStairs` holds when no path without stairs lies within the cut-off. */
export const NO_STAIRS_FREE_PATH = 0xffff;

/** The longest cut-off a matrix can have: one less than the mark above. */
export const MAX_CUT_OFF_SECONDS = 65_534;

/**
 * A matrix as the lookup reads it and as the `PMX` file stores it. The pairs
 * of Place `p` are those at `firstPair[p]` up to, not including,
 * `firstPair[p + 1]`, in ascending order of the Place they lead to.
 */
export interface SparseMatrix {
  readonly travelMode: TravelMode;
  readonly placeCount: number;
  readonly pairCount: number;
  /** Pairs that take longer than this are not stored. */
  readonly cutOffSeconds: number;
  /** The node of the graph each Place stands at. */
  readonly placeNode: Uint32Array;
  readonly firstPair: Uint32Array;
  /** The Place each pair leads to. */
  readonly to: Uint32Array;
  /** Whole seconds at normal pace on the shortest path. */
  readonly seconds: Uint16Array;
  /** The same on the shortest path without stairs, or {@link NO_STAIRS_FREE_PATH}. */
  readonly secondsNoStairs: Uint16Array;
}

/** One stored pair, as the builder of a matrix takes it. */
export interface MatrixPair {
  readonly from: number;
  readonly to: number;
  readonly seconds: number;
  /** `null` when no path without stairs lies within the cut-off. */
  readonly secondsNoStairs: number | null;
}

function isIndexBelow(value: number, count: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < count;
}

/**
 * What is wrong with the arrays of a matrix, or `null` when the lookup can
 * read them: the pairs of the Places follow one another and cover every pair;
 * the pairs of a Place lead to other Places of the matrix, in ascending order
 * and each once; no time is beyond the cut-off; and a walk without stairs is
 * never shorter than the walk with them.
 */
export function matrixFault(matrix: SparseMatrix): string | null {
  const { placeCount, pairCount, cutOffSeconds, firstPair, to } = matrix;
  if (cutOffSeconds > MAX_CUT_OFF_SECONDS) {
    return `the cut-off of ${cutOffSeconds} s is above ${MAX_CUT_OFF_SECONDS} s`;
  }
  if (firstPair[0] !== 0 || firstPair[placeCount] !== pairCount) {
    return 'the pairs of the Places do not cover the pairs of the matrix';
  }
  for (let place = 0; place < placeCount; place += 1) {
    const start = firstPair[place] ?? 0;
    const end = firstPair[place + 1] ?? 0;
    if (start > end) return `the pairs of Place ${place} end before they start`;

    for (let pair = start; pair < end && pair < pairCount; pair += 1) {
      const other = to[pair] ?? placeCount;
      if (other >= placeCount) return `pair ${pair} leads to a Place that is not in the matrix`;
      if (other === place) return `pair ${pair} leads from Place ${place} to itself`;
      if (pair > start && other <= (to[pair - 1] ?? 0)) {
        return `the pairs of Place ${place} are not in ascending order`;
      }

      const seconds = matrix.seconds[pair] ?? 0;
      const free = matrix.secondsNoStairs[pair] ?? 0;
      if (seconds > cutOffSeconds) return `pair ${pair} takes longer than the cut-off`;
      if (free !== NO_STAIRS_FREE_PATH && (free > cutOffSeconds || free < seconds)) {
        return `pair ${pair} has a time without stairs that is beyond the cut-off or below its time with them`;
      }
    }
  }
  return null;
}

/**
 * Builds a matrix from its pairs, in whatever order they come.
 *
 * Throws a `RangeError` for a pair the layout forbids — see
 * {@link matrixFault} — and for a pair given twice.
 */
export function buildSparseMatrix(input: {
  readonly travelMode: TravelMode;
  /** The node of the graph each Place stands at, in the order of the Places. */
  readonly placeNode: ArrayLike<number>;
  readonly cutOffSeconds: number;
  readonly pairs: readonly MatrixPair[];
}): SparseMatrix {
  const { travelMode, cutOffSeconds } = input;
  const placeCount = input.placeNode.length;
  if (!isIndexBelow(cutOffSeconds, MAX_CUT_OFF_SECONDS + 1)) {
    throw new RangeError(
      `A cut-off is a whole number of seconds up to ${MAX_CUT_OFF_SECONDS}, not ${cutOffSeconds}.`,
    );
  }
  const placeNode = new Uint32Array(placeCount);
  for (let place = 0; place < placeCount; place += 1) {
    const node = input.placeNode[place] ?? -1;
    if (!isIndexBelow(node, 0x1_0000_0000)) {
      throw new RangeError(`Place ${place} stands at ${node}, which is no node index.`);
    }
    placeNode[place] = node;
  }
  for (const pair of input.pairs) {
    const times = [pair.seconds, pair.secondsNoStairs ?? 0];
    if (
      !isIndexBelow(pair.from, placeCount) ||
      !isIndexBelow(pair.to, placeCount) ||
      !times.every((time) => isIndexBelow(time, cutOffSeconds + 1))
    ) {
      throw new RangeError(
        `The pair ${pair.from} → ${pair.to} names a Place outside the ${placeCount} of the matrix, or a time that is not a whole number of seconds within the cut-off.`,
      );
    }
  }

  const pairs = [...input.pairs].sort((a, b) =>
    a.from !== b.from ? a.from - b.from : a.to - b.to,
  );
  const pairCount = pairs.length;
  const firstPair = new Uint32Array(placeCount + 1);
  const to = new Uint32Array(pairCount);
  const seconds = new Uint16Array(pairCount);
  const secondsNoStairs = new Uint16Array(pairCount);

  pairs.forEach((pair, index) => {
    firstPair[pair.from + 1] = (firstPair[pair.from + 1] ?? 0) + 1;
    to[index] = pair.to;
    seconds[index] = pair.seconds;
    secondsNoStairs[index] = pair.secondsNoStairs ?? NO_STAIRS_FREE_PATH;
  });
  for (let place = 0; place < placeCount; place += 1) {
    firstPair[place + 1] = (firstPair[place + 1] ?? 0) + (firstPair[place] ?? 0);
  }

  const matrix: SparseMatrix = {
    travelMode,
    placeCount,
    pairCount,
    cutOffSeconds,
    placeNode,
    firstPair,
    to,
    seconds,
    secondsNoStairs,
  };
  const fault = matrixFault(matrix);
  if (fault !== null) throw new RangeError(`The matrix cannot be built: ${fault}.`);
  return matrix;
}

/** Index of the stored pair `from` → `to`, or -1 when it is not stored. */
function pairIndex(matrix: SparseMatrix, from: number, to: number): number {
  let low = matrix.firstPair[from] ?? 0;
  let high = (matrix.firstPair[from + 1] ?? 0) - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const other = matrix.to[middle] ?? 0;
    if (other === to) return middle;
    if (other < to) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

/**
 * Walking time from one Place to another in whole seconds at normal pace, as
 * the matrix stores it.
 *
 * Returns `null` — "no path" — for a pair that is not stored, and for a stored
 * pair with no path without stairs when stairs are to be avoided. A pair
 * beyond the walking cut-off is never guessed and never free (ADR-0009,
 * point 4). From a Place to itself the time is zero.
 */
export function storedSeconds(
  matrix: SparseMatrix,
  fromPlace: number,
  toPlace: number,
  avoidStairs: boolean,
): number | null {
  if (!isIndexBelow(fromPlace, matrix.placeCount) || !isIndexBelow(toPlace, matrix.placeCount)) {
    throw new RangeError(
      `${fromPlace} → ${toPlace} is no pair of a matrix of ${matrix.placeCount} Places.`,
    );
  }
  if (fromPlace === toPlace) return 0;

  const pair = pairIndex(matrix, fromPlace, toPlace);
  if (pair < 0) return null;
  if (!avoidStairs) return matrix.seconds[pair] ?? null;

  const free = matrix.secondsNoStairs[pair] ?? NO_STAIRS_FREE_PATH;
  return free === NO_STAIRS_FREE_PATH ? null : free;
}

/**
 * Every pair a Place leads to in the matrix, in ascending order of the Place
 * it leads to, with the time {@link storedSeconds} gives for it — `null` for
 * a stored pair with no path without stairs when stairs are to be avoided.
 * A pair that is not stored is not visited, and neither is the Place itself.
 *
 * It reads the pairs of one Place in one run, where asking for each pair
 * would search the row of the Place again every time.
 */
export function forEachStoredPair(
  matrix: SparseMatrix,
  fromPlace: number,
  avoidStairs: boolean,
  visit: (toPlace: number, seconds: number | null) => void,
): void {
  if (!isIndexBelow(fromPlace, matrix.placeCount)) {
    throw new RangeError(`${fromPlace} is no Place of a matrix of ${matrix.placeCount} Places.`);
  }
  const end = matrix.firstPair[fromPlace + 1] ?? 0;
  for (let pair = matrix.firstPair[fromPlace] ?? 0; pair < end; pair += 1) {
    const toPlace = matrix.to[pair] ?? 0;
    if (toPlace === fromPlace) continue;
    if (!avoidStairs) {
      visit(toPlace, matrix.seconds[pair] ?? null);
      continue;
    }
    const free = matrix.secondsNoStairs[pair] ?? NO_STAIRS_FREE_PATH;
    visit(toPlace, free === NO_STAIRS_FREE_PATH ? null : free);
  }
}

function hasStairs(graph: PedestrianGraph): boolean {
  return graph.flags.some((flags) => (flags & STAIRS_FLAG) !== 0);
}

/**
 * Computes the matrix of a city from its graph, with the search every other
 * time of this package comes from: one search from each Place, and a second
 * without stairs where the graph has any.
 *
 * Pairs are directed, and each direction is stored on its own: the pair
 * `a` → `b` is stored when the shortest walk from `a` to `b` takes no longer
 * than the cut-off, whatever the walk back takes. On a one-way passage one
 * direction is therefore stored and the other is "no path" — exactly what a
 * search between the nodes of the two Places answers within the cut-off. The
 * time without stairs is per direction too. A Place is never paired with
 * itself, and two Places at one node are a pair of no time.
 */
export function computeSparseMatrix(
  graph: PedestrianGraph,
  placeNode: ArrayLike<number>,
  cutOffSeconds: number,
): SparseMatrix {
  const placeCount = placeNode.length;
  const nodes = new Uint32Array(placeCount);
  for (let place = 0; place < placeCount; place += 1) {
    const node = placeNode[place] ?? -1;
    if (!isIndexBelow(node, graph.nodeCount)) {
      throw new RangeError(
        `Place ${place} stands at ${node}, which is no node of a graph of ${graph.nodeCount} nodes.`,
      );
    }
    nodes[place] = node;
  }
  if (!isIndexBelow(cutOffSeconds, MAX_CUT_OFF_SECONDS + 1)) {
    throw new RangeError(
      `A cut-off is a whole number of seconds up to ${MAX_CUT_OFF_SECONDS}, not ${cutOffSeconds}.`,
    );
  }

  const search = new PathSearch(graph);
  const stairs = hasStairs(graph);
  // Every walk within the cut-off, each direction found by the search from its own start.
  const pairs: MatrixPair[] = [];

  for (let from = 0; from < placeCount; from += 1) {
    const row: { to: number; seconds: number; secondsNoStairs: number | null }[] = [];
    search.run(nodes[from] ?? 0, { avoidStairs: false, cutOffSeconds, until: null });
    for (let to = 0; to < placeCount; to += 1) {
      const seconds = to === from ? null : search.secondsTo(nodes[to] ?? 0);
      if (seconds !== null) row.push({ to, seconds, secondsNoStairs: stairs ? null : seconds });
    }
    if (stairs && row.length > 0) {
      search.run(nodes[from] ?? 0, { avoidStairs: true, cutOffSeconds, until: null });
      for (const pair of row) pair.secondsNoStairs = search.secondsTo(nodes[pair.to] ?? 0);
    }
    for (const pair of row) pairs.push({ from, ...pair });
  }

  return buildSparseMatrix({
    travelMode: graph.travelMode,
    placeNode: nodes,
    cutOffSeconds,
    pairs,
  });
}

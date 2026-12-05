import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildGraph, type PedestrianGraph } from './graph.ts';
import { PathSearch } from './search.ts';
import {
  buildSparseMatrix,
  computeSparseMatrix,
  forEachStoredPair,
  type MatrixPair,
  type SparseMatrix,
  storedSeconds,
} from './sparse-matrix.ts';
import { indices, type Streets, streetsArbitrary } from './testing/streets.ts';

const pair = (
  from: number,
  to: number,
  seconds: number,
  secondsNoStairs: number | null = seconds,
): MatrixPair => ({ from, to, seconds, secondsNoStairs });

/** Three Places: 0 and 1 are 2 min apart, 3 min without stairs one way and not at all the other. */
const matrix = buildSparseMatrix({
  travelMode: 'foot',
  placeNode: [5, 9, 2],
  cutOffSeconds: 1800,
  pairs: [pair(1, 0, 120, null), pair(0, 1, 120, 180)],
});

describe('storedSeconds', () => {
  it('reads a stored time', () => {
    expect(storedSeconds(matrix, 0, 1, false)).toBe(120);
    expect(storedSeconds(matrix, 1, 0, false)).toBe(120);
  });

  it('reads the time without stairs when stairs are to be avoided', () => {
    expect(storedSeconds(matrix, 0, 1, true)).toBe(180);
  });

  it('is zero from a Place to itself', () => {
    expect(storedSeconds(matrix, 2, 2, false)).toBe(0);
    expect(storedSeconds(matrix, 2, 2, true)).toBe(0);
  });

  it('a pair with no stored time and no path returns "no path"', () => {
    // Place 2 is beyond the walking cut-off of both others: never guessed, never free.
    expect(storedSeconds(matrix, 0, 2, false)).toBeNull();
    expect(storedSeconds(matrix, 2, 0, false)).toBeNull();
    expect(storedSeconds(matrix, 2, 1, true)).toBeNull();
  });

  it('a stored pair with no way round the stairs returns "no path" when they are avoided', () => {
    expect(storedSeconds(matrix, 1, 0, true)).toBeNull();
  });

  it.each([
    [-1, 0],
    [0, 3],
    [1.5, 0],
  ])('refuses the pair %s → %s, which names no Place of the matrix', (from, to) => {
    expect(() => storedSeconds(matrix, from, to, false)).toThrow(RangeError);
  });
});

describe('forEachStoredPair', () => {
  const pairsOf = (from: number, avoidStairs: boolean): [number, number | null][] => {
    const visited: [number, number | null][] = [];
    forEachStoredPair(matrix, from, avoidStairs, (to, seconds) => visited.push([to, seconds]));
    return visited;
  };

  it('visits the stored pairs of a Place with the times storedSeconds reads', () => {
    expect(pairsOf(0, false)).toEqual([[1, 120]]);
    expect(pairsOf(0, true)).toEqual([[1, 180]]);
    expect(pairsOf(1, false)).toEqual([[0, 120]]);
  });

  it('visits a stored pair with no way round the stairs as "no path" when they are avoided', () => {
    expect(pairsOf(1, true)).toEqual([[0, null]]);
  });

  it('visits nothing for a Place beyond the cut-off of every other', () => {
    expect(pairsOf(2, false)).toEqual([]);
  });

  it('visits for every Place of a city exactly the pairs storedSeconds stores', () => {
    fc.assert(
      fc.property(
        townArbitrary,
        fc.boolean(),
        ({ streets, placeNode, cutOffSeconds }, avoidStairs) => {
          const city = computeSparseMatrix(footGraph(streets), placeNode, cutOffSeconds);
          for (const from of indices(placeNode.length)) {
            const visited = new Map<number, number | null>();
            forEachStoredPair(city, from, avoidStairs, (to, seconds) => visited.set(to, seconds));
            for (const to of indices(placeNode.length)) {
              if (to === from) continue;
              const stored = storedSeconds(city, from, to, avoidStairs);
              if (visited.has(to)) expect(visited.get(to)).toBe(stored);
              else expect(stored).toBeNull();
            }
          }
        },
      ),
    );
  });

  it('refuses a Place the matrix does not hold', () => {
    expect(() => {
      forEachStoredPair(matrix, 3, false, () => undefined);
    }).toThrow(RangeError);
  });
});

describe('buildSparseMatrix', () => {
  it('keeps the pairs of a Place in ascending order of the Place they lead to', () => {
    const built = buildSparseMatrix({
      travelMode: 'foot',
      placeNode: [0, 1, 2],
      cutOffSeconds: 600,
      pairs: [pair(0, 2, 30), pair(2, 0, 30), pair(0, 1, 10), pair(1, 0, 10)],
    });

    expect(built.placeCount).toBe(3);
    expect(built.pairCount).toBe(4);
    expect([...built.firstPair]).toEqual([0, 2, 3, 4]);
    expect([...built.to]).toEqual([1, 2, 0, 0]);
    expect([...built.seconds]).toEqual([10, 30, 10, 30]);
  });

  it.each([
    ['a Place with itself', [pair(1, 1, 0)]],
    ['a pair stored twice', [pair(0, 1, 10), pair(0, 1, 12)]],
    ['a Place that is not in the matrix', [pair(0, 3, 10)]],
    ['a time beyond the cut-off', [pair(0, 1, 601)]],
    ['a time without stairs beyond the cut-off', [pair(0, 1, 10, 601)]],
    ['a time without stairs shorter than the time with them', [pair(0, 1, 10, 9)]],
    ['a time that is not whole', [pair(0, 1, 10.5)]],
  ])('refuses %s', (_, pairs) => {
    expect(() =>
      buildSparseMatrix({ travelMode: 'foot', placeNode: [0, 1, 2], cutOffSeconds: 600, pairs }),
    ).toThrow(RangeError);
  });

  it('refuses a cut-off above 65 534 seconds, which the file cannot tell from "no path"', () => {
    const build = (cutOffSeconds: number) =>
      buildSparseMatrix({ travelMode: 'foot', placeNode: [0], cutOffSeconds, pairs: [] });

    expect(build(65_534).cutOffSeconds).toBe(65_534);
    expect(() => build(65_535)).toThrow(RangeError);
  });
});

/** Streets with Places standing at some of their nodes, and a cut-off. */
const townArbitrary = streetsArbitrary({ twoWay: false }).chain((streets) =>
  fc.record({
    streets: fc.constant(streets),
    placeNode: fc.array(fc.integer({ min: 0, max: streets.nodeCount - 1 }), { maxLength: 7 }),
    cutOffSeconds: fc.integer({ min: 0, max: 60 }),
  }),
);

function searched(
  graph: PedestrianGraph,
  fromNode: number,
  toNode: number,
  avoidStairs: boolean,
): number | null {
  const search = new PathSearch(graph);
  search.run(fromNode, { avoidStairs, cutOffSeconds: null, until: null });
  return search.secondsTo(toNode);
}

function footGraph(streets: Streets): PedestrianGraph {
  return buildGraph({ travelMode: 'foot', ...streets });
}

function isStored(computed: SparseMatrix, from: number, to: number): boolean {
  const row = computed.to.subarray(computed.firstPair[from], computed.firstPair[from + 1]);
  return row.includes(to);
}

describe('computeSparseMatrix', () => {
  it('stores a pair exactly when the walk takes no longer than the cut-off, each direction on its own', () => {
    fc.assert(
      fc.property(townArbitrary, ({ streets, placeNode, cutOffSeconds }) => {
        const graph = footGraph(streets);
        const computed = computeSparseMatrix(graph, placeNode, cutOffSeconds);
        const node = (place: number): number => placeNode[place] ?? -1;

        for (const from of indices(placeNode.length)) {
          for (const to of indices(placeNode.length)) {
            if (from === to) {
              expect(isStored(computed, from, to)).toBe(false);
              continue;
            }
            // Whatever the walk back takes.
            const there = searched(graph, node(from), node(to), false);
            const near = there !== null && there <= cutOffSeconds;

            expect(isStored(computed, from, to)).toBe(near);
            expect(storedSeconds(computed, from, to, false)).toBe(near ? there : null);
          }
        }
      }),
    );
  });

  it('on a one-way passage stores the direction that can be walked, and the other is "no path"', () => {
    // From node 0 a passage of 5 s leads to node 1, and nothing leads back.
    const graph = footGraph({
      nodeCount: 2,
      edges: [{ from: 0, to: 1, deciseconds: 50, stairs: false }],
    });
    const computed = computeSparseMatrix(graph, [0, 1], 600);

    expect(computed.pairCount).toBe(1);
    expect(isStored(computed, 0, 1)).toBe(true);
    expect(isStored(computed, 1, 0)).toBe(false);
    expect(storedSeconds(computed, 0, 1, false)).toBe(5);
    expect(storedSeconds(computed, 1, 0, false)).toBeNull();

    // The lookup says what a search between the nodes of the two Places says.
    expect(storedSeconds(computed, 0, 1, false)).toBe(searched(graph, 0, 1, false));
    expect(storedSeconds(computed, 1, 0, false)).toBe(searched(graph, 1, 0, false));
  });

  it('keeps the time without stairs of each direction on its own', () => {
    // 0 → 1 is a stairway of 3 s with a way round of 20 s; 1 → 0 has the stairway alone.
    const graph = footGraph({
      nodeCount: 3,
      edges: [
        { from: 0, to: 1, deciseconds: 30, stairs: true },
        { from: 1, to: 0, deciseconds: 30, stairs: true },
        { from: 0, to: 2, deciseconds: 100, stairs: false },
        { from: 2, to: 1, deciseconds: 100, stairs: false },
      ],
    });
    const computed = computeSparseMatrix(graph, [0, 1], 600);

    expect(storedSeconds(computed, 0, 1, false)).toBe(3);
    expect(storedSeconds(computed, 0, 1, true)).toBe(20);
    expect(storedSeconds(computed, 1, 0, false)).toBe(3);
    expect(storedSeconds(computed, 1, 0, true)).toBeNull();
  });

  it('stores beside each time the time without stairs, when there is one within the cut-off', () => {
    fc.assert(
      fc.property(townArbitrary, ({ streets, placeNode, cutOffSeconds }) => {
        const graph = footGraph(streets);
        const computed = computeSparseMatrix(graph, placeNode, cutOffSeconds);

        for (const from of indices(placeNode.length)) {
          for (const to of indices(placeNode.length)) {
            if (from === to || !isStored(computed, from, to)) continue;

            const free = searched(graph, placeNode[from] ?? -1, placeNode[to] ?? -1, true);
            const expected = free !== null && free <= cutOffSeconds ? free : null;
            expect(storedSeconds(computed, from, to, true)).toBe(expected);
          }
        }
      }),
    );
  });

  it('gives the same matrix when the edges are given in a different order', () => {
    fc.assert(
      fc.property(townArbitrary, ({ streets, placeNode, cutOffSeconds }) => {
        const reversed = { ...streets, edges: [...streets.edges].reverse() };

        expect(computeSparseMatrix(footGraph(reversed), placeNode, cutOffSeconds)).toEqual(
          computeSparseMatrix(footGraph(streets), placeNode, cutOffSeconds),
        );
      }),
    );
  });

  it('stores two Places at one node as a walk of no time, not as one Place', () => {
    const graph = footGraph({ nodeCount: 1, edges: [] });
    const computed = computeSparseMatrix(graph, [0, 0], 600);

    expect(computed.pairCount).toBe(2);
    expect(storedSeconds(computed, 0, 1, false)).toBe(0);
    expect(storedSeconds(computed, 1, 0, true)).toBe(0);
  });

  it('takes the Travel Mode of the graph and keeps the cut-off and the nodes of the Places', () => {
    const graph = buildGraph({ travelMode: 'bicycle', nodeCount: 4, edges: [] });
    const computed = computeSparseMatrix(graph, [3, 1], 900);

    expect(computed.travelMode).toBe('bicycle');
    expect(computed.cutOffSeconds).toBe(900);
    expect([...computed.placeNode]).toEqual([3, 1]);
  });

  it('refuses a Place at a node that is not in the graph', () => {
    const graph = footGraph({ nodeCount: 2, edges: [] });

    expect(() => computeSparseMatrix(graph, [0, 2], 600)).toThrow(RangeError);
  });
});

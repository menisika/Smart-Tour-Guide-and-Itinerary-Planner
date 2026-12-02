import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildGraph, type GraphEdge, type PedestrianGraph } from './graph.ts';
import { readGraph, writeGraph } from './graph-format.ts';
import { PathSearch } from './search.ts';
import {
  indices,
  referenceDeciseconds,
  reorderedArbitrary,
  type Streets,
  streetsArbitrary,
  wholeSeconds,
} from './testing/streets.ts';

const ANYWHERE = { cutOffSeconds: null, until: null } as const;

const street = (a: number, b: number, deciseconds: number, stairs = false): GraphEdge[] => [
  { from: a, to: b, deciseconds, stairs },
  { from: b, to: a, deciseconds, stairs },
];

function footGraph(streets: Streets): PedestrianGraph {
  return buildGraph({ travelMode: 'foot', ...streets });
}

/** Whole seconds between every two nodes, `null` where there is no path. */
function allSeconds(graph: PedestrianGraph, avoidStairs: boolean): (number | null)[][] {
  const search = new PathSearch(graph);
  return indices(graph.nodeCount).map((from) => {
    search.run(from, { ...ANYWHERE, avoidStairs });
    return indices(graph.nodeCount).map((to) => search.secondsTo(to));
  });
}

/** The path between every two nodes, `null` where there is none. */
function allPaths(graph: PedestrianGraph, avoidStairs: boolean): (readonly number[] | null)[][] {
  const search = new PathSearch(graph);
  return indices(graph.nodeCount).map((from) => {
    search.run(from, { ...ANYWHERE, avoidStairs });
    return indices(graph.nodeCount).map((to) => search.pathTo(to));
  });
}

const eitherWay = fc.boolean();

describe('walking times over generated graphs', () => {
  it('are the shortest: they equal the times found by trying every way', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), eitherWay, (streets, avoidStairs) => {
        const expected = referenceDeciseconds(streets, avoidStairs).map((row) =>
          row.map(wholeSeconds),
        );
        expect(allSeconds(footGraph(streets), avoidStairs)).toEqual(expected);
      }),
    );
  });

  it('are symmetric where the edges are', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: true }), eitherWay, (streets, avoidStairs) => {
        const seconds = allSeconds(footGraph(streets), avoidStairs);
        for (const from of indices(streets.nodeCount)) {
          for (const to of indices(streets.nodeCount)) {
            expect(seconds[from]?.[to]).toBe(seconds[to]?.[from]);
          }
        }
      }),
    );
  });

  it('keep the triangle inequality: a stop on the way never shortens the walk', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), eitherWay, (streets, avoidStairs) => {
        const seconds = allSeconds(footGraph(streets), avoidStairs);
        const at = (from: number, to: number): number | null => seconds[from]?.[to] ?? null;

        for (const from of indices(streets.nodeCount)) {
          for (const via of indices(streets.nodeCount)) {
            for (const to of indices(streets.nodeCount)) {
              const first = at(from, via);
              const second = at(via, to);
              if (first === null || second === null) continue;

              const direct = at(from, to);
              expect(direct).not.toBeNull();
              expect(direct).toBeLessThanOrEqual(first + second);
            }
          }
        }
      }),
    );
  });

  it('are never shorter without stairs than with them', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), (streets) => {
        const graph = footGraph(streets);
        const withStairs = allSeconds(graph, false);
        const withoutStairs = allSeconds(graph, true);

        for (const from of indices(streets.nodeCount)) {
          for (const to of indices(streets.nodeCount)) {
            const free = withoutStairs[from]?.[to] ?? null;
            if (free === null) continue;

            const any = withStairs[from]?.[to] ?? null;
            expect(any).not.toBeNull();
            expect(free).toBeGreaterThanOrEqual(any ?? 0);
          }
        }
      }),
    );
  });

  it('are the same, path for path, when the edges are given in a different order', () => {
    fc.assert(
      fc.property(
        streetsArbitrary({ twoWay: false }).chain((streets) =>
          fc.tuple(fc.constant(streets), reorderedArbitrary(streets)),
        ),
        eitherWay,
        ([streets, reordered], avoidStairs) => {
          const first = footGraph(streets);
          const second = footGraph(reordered);

          expect(allSeconds(second, avoidStairs)).toEqual(allSeconds(first, avoidStairs));
          expect(allPaths(second, avoidStairs)).toEqual(allPaths(first, avoidStairs));
        },
      ),
    );
  });

  it('do not depend on the order of the edges inside a graph either', () => {
    // A graph read from a file is searched as it is, sorted or not.
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), eitherWay, (streets, avoidStairs) => {
        const sorted = footGraph(streets);
        const unsorted: PedestrianGraph = {
          ...sorted,
          head: sorted.head.slice(),
          cost: sorted.cost.slice(),
          flags: sorted.flags.slice(),
        };
        for (const node of indices(sorted.nodeCount)) {
          const from = sorted.firstOut[node] ?? 0;
          const to = sorted.firstOut[node + 1] ?? 0;
          unsorted.head.subarray(from, to).reverse();
          unsorted.cost.subarray(from, to).reverse();
          unsorted.flags.subarray(from, to).reverse();
        }

        expect(allSeconds(unsorted, avoidStairs)).toEqual(allSeconds(sorted, avoidStairs));
        expect(allPaths(unsorted, avoidStairs)).toEqual(allPaths(sorted, avoidStairs));
      }),
    );
  });

  it('come with a path that can be walked and takes exactly that long', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), eitherWay, (streets, avoidStairs) => {
        const graph = footGraph(streets);
        const search = new PathSearch(graph);
        const cheapest = (from: number, to: number): number | null => {
          const costs = streets.edges
            .filter((edge) => edge.from === from && edge.to === to)
            .filter((edge) => !(avoidStairs && edge.stairs))
            .map((edge) => edge.deciseconds);
          return costs.length === 0 ? null : Math.min(...costs);
        };

        for (const from of indices(streets.nodeCount)) {
          search.run(from, { ...ANYWHERE, avoidStairs });
          for (const to of indices(streets.nodeCount)) {
            const path = search.pathTo(to);
            if (path === null) {
              expect(search.secondsTo(to)).toBeNull();
              continue;
            }

            expect(path[0]).toBe(from);
            expect(path.at(-1)).toBe(to);
            expect(new Set(path).size).toBe(path.length);

            let deciseconds = 0;
            path.slice(1).forEach((node, index) => {
              const step = cheapest(path[index] ?? -1, node);
              expect(step).not.toBeNull();
              deciseconds += step ?? 0;
            });
            expect(search.decisecondsTo(to)).toBe(deciseconds);
            expect(search.secondsTo(to)).toBe(wholeSeconds(deciseconds));
          }
        }
      }),
    );
  });
});

describe('a search from one node', () => {
  it('sums a path in deciseconds and rounds it up to whole seconds once', () => {
    // Three edges of 0.4 s: 1.2 s is 2 s, where three rounded seconds would be 3.
    const graph = footGraph({
      nodeCount: 4,
      edges: [...street(0, 1, 4), ...street(1, 2, 4), ...street(2, 3, 4)],
    });
    const search = new PathSearch(graph);

    search.run(0, { ...ANYWHERE, avoidStairs: false });

    expect(search.decisecondsTo(3)).toBe(12);
    expect(search.secondsTo(3)).toBe(2);
    expect(search.secondsTo(1)).toBe(1);
    expect(search.secondsTo(0)).toBe(0);
  });

  it('breaks a tie between two equal paths by the lower node index', () => {
    // 0 → 3 takes 20 s through 1 and through 2.
    const edges = [
      ...street(0, 2, 100),
      ...street(2, 3, 100),
      ...street(0, 1, 100),
      ...street(1, 3, 100),
    ];
    const search = new PathSearch(footGraph({ nodeCount: 4, edges }));

    search.run(0, { ...ANYWHERE, avoidStairs: false });
    expect(search.pathTo(3)).toEqual([0, 1, 3]);

    search.run(3, { ...ANYWHERE, avoidStairs: false });
    expect(search.pathTo(0)).toEqual([3, 1, 0]);
  });

  it('of two equally short ways into a node keeps the one through the lower node index', () => {
    // 0 → 3 takes 2 s through 2, which is reached first, and through 1.
    const edges = [
      { from: 0, to: 2, deciseconds: 5, stairs: false },
      { from: 2, to: 3, deciseconds: 15, stairs: false },
      { from: 0, to: 1, deciseconds: 10, stairs: false },
      { from: 1, to: 3, deciseconds: 10, stairs: false },
    ];
    const search = new PathSearch(footGraph({ nodeCount: 4, edges }));

    search.run(0, { ...ANYWHERE, avoidStairs: false });

    expect(search.pathTo(3)).toEqual([0, 1, 3]);
  });

  it('finishes with the lower node index first when two nodes are equally far', () => {
    // 1 and 2 are both 1 s from 3, and a free edge leads from 1 to 2. Node 1 is
    // finished with first, so the walk to 2 goes through it — also when the
    // edges of node 3 are stored in descending order, as no builder stores them.
    const unsorted: PedestrianGraph = {
      travelMode: 'foot',
      nodeCount: 4,
      edgeCount: 3,
      firstOut: Uint32Array.of(0, 0, 1, 1, 3),
      head: Uint32Array.of(2, 2, 1),
      cost: Uint16Array.of(0, 10, 10),
      flags: Uint8Array.of(0, 0, 0),
    };
    const search = new PathSearch(unsorted);

    search.run(3, { ...ANYWHERE, avoidStairs: false });

    expect(search.pathTo(2)).toEqual([3, 1, 2]);
  });

  it('goes round the stairs when asked to, and says so when it cannot', () => {
    const graph = footGraph({
      nodeCount: 4,
      edges: [
        ...street(0, 1, 50, true),
        ...street(0, 2, 200),
        ...street(2, 1, 200),
        ...street(1, 3, 10, true),
      ],
    });
    const search = new PathSearch(graph);

    search.run(0, { ...ANYWHERE, avoidStairs: false });
    expect(search.secondsTo(1)).toBe(5);
    expect(search.pathTo(3)).toEqual([0, 1, 3]);

    search.run(0, { ...ANYWHERE, avoidStairs: true });
    expect(search.secondsTo(1)).toBe(40);
    expect(search.pathTo(1)).toEqual([0, 2, 1]);
    expect(search.secondsTo(3)).toBeNull();
    expect(search.pathTo(3)).toBeNull();
  });

  it('reads stairs from bit 0 alone: a flag it does not know changes nothing', () => {
    const file = writeGraph(
      footGraph({
        nodeCount: 2,
        edges: [
          { from: 0, to: 1, deciseconds: 50, stairs: true },
          { from: 1, to: 0, deciseconds: 70, stairs: false },
        ],
      }),
    );
    // The two flags are the last two bytes: stairs with an unknown bit, an unknown bit alone.
    file[file.length - 2] = 0b0100_0001;
    file[file.length - 1] = 0b1000_0010;
    const search = new PathSearch(readGraph(file, 'foot'));

    search.run(0, { ...ANYWHERE, avoidStairs: true });
    expect(search.secondsTo(1)).toBeNull();

    search.run(1, { ...ANYWHERE, avoidStairs: true });
    expect(search.secondsTo(0)).toBe(7);
  });

  it('finds nothing beyond the cut-off and keeps what lies exactly on it', () => {
    const graph = footGraph({
      nodeCount: 4,
      edges: [...street(0, 1, 100), ...street(1, 2, 100), ...street(2, 3, 1)],
    });
    const search = new PathSearch(graph);

    search.run(0, { avoidStairs: false, cutOffSeconds: 20, until: null });

    expect(search.secondsTo(1)).toBe(10);
    expect(search.secondsTo(2)).toBe(20);
    expect(search.secondsTo(3)).toBeNull();
    expect(search.pathTo(3)).toBeNull();
  });

  it('gives a pair the same time with a cut-off as without, or no path', () => {
    fc.assert(
      fc.property(
        streetsArbitrary({ twoWay: false }),
        fc.integer({ min: 0, max: 60 }),
        eitherWay,
        (streets, cutOffSeconds, avoidStairs) => {
          const graph = footGraph(streets);
          const everywhere = allSeconds(graph, avoidStairs);
          const search = new PathSearch(graph);

          for (const from of indices(streets.nodeCount)) {
            search.run(from, { avoidStairs, cutOffSeconds, until: null });
            for (const to of indices(streets.nodeCount)) {
              const seconds = everywhere[from]?.[to] ?? null;
              const within = seconds !== null && seconds <= cutOffSeconds;
              expect(search.secondsTo(to)).toBe(within ? seconds : null);
            }
          }
        },
      ),
    );
  });

  it('stopped at a target answers for the target as a whole search does', () => {
    fc.assert(
      fc.property(streetsArbitrary({ twoWay: false }), eitherWay, (streets, avoidStairs) => {
        const graph = footGraph(streets);
        const whole = new PathSearch(graph);
        const stopped = new PathSearch(graph);

        for (const from of indices(streets.nodeCount)) {
          whole.run(from, { ...ANYWHERE, avoidStairs });
          for (const to of indices(streets.nodeCount)) {
            stopped.run(from, { avoidStairs, cutOffSeconds: null, until: to });
            expect(stopped.secondsTo(to)).toBe(whole.secondsTo(to));
            expect(stopped.pathTo(to)).toEqual(whole.pathTo(to));
          }
        }
      }),
    );
  });

  it('stopped at a target does not answer for a node it has not finished with', () => {
    const graph = footGraph({
      nodeCount: 3,
      edges: [...street(0, 1, 10), ...street(0, 2, 500), ...street(1, 2, 20)],
    });
    const search = new PathSearch(graph);

    search.run(0, { avoidStairs: false, cutOffSeconds: null, until: 1 });

    // Node 2 has been seen at 50 s, and its real time is 3 s.
    expect(search.secondsTo(1)).toBe(1);
    expect(search.secondsTo(2)).toBeNull();
    expect(search.pathTo(2)).toBeNull();
  });

  it('forgets the search before: the same searcher gives the same answers again', () => {
    fc.assert(
      fc.property(
        streetsArbitrary({ twoWay: false }),
        fc.array(fc.tuple(fc.nat(), fc.boolean(), fc.option(fc.integer({ min: 0, max: 40 }))), {
          maxLength: 6,
        }),
        (streets, runs) => {
          const graph = footGraph(streets);
          const reused = new PathSearch(graph);

          for (const [seed, avoidStairs, cutOffSeconds] of runs) {
            const from = seed % streets.nodeCount;
            const options = { avoidStairs, cutOffSeconds, until: null };
            const fresh = new PathSearch(graph);
            reused.run(from, options);
            fresh.run(from, options);

            for (const to of indices(streets.nodeCount)) {
              expect(reused.secondsTo(to)).toBe(fresh.secondsTo(to));
              expect(reused.pathTo(to)).toEqual(fresh.pathTo(to));
            }
          }
        },
      ),
    );
  });

  it('never lets a time wrap round: a walk too long to count is no path', () => {
    // 70 000 edges of 65 535 deciseconds add up to more than 32 bits hold.
    const nodeCount = 70_001;
    const edges = indices(nodeCount - 1).map((node) => ({
      from: node,
      to: node + 1,
      deciseconds: 65_535,
      stairs: false,
    }));
    const search = new PathSearch(footGraph({ nodeCount, edges }));

    search.run(0, { ...ANYWHERE, avoidStairs: false });

    expect(search.decisecondsTo(65_536)).toBe(65_536 * 65_535);
    expect(search.secondsTo(65_536)).toBe(429_490_176);
    expect(search.secondsTo(65_537)).toBeNull();
    expect(search.secondsTo(nodeCount - 1)).toBeNull();
  });

  it.each([-1, 3, 1.5])('refuses to start at %s, which is no node of the graph', (source) => {
    const search = new PathSearch(footGraph({ nodeCount: 3, edges: [] }));

    expect(() => {
      search.run(source, { ...ANYWHERE, avoidStairs: false });
    }).toThrow(RangeError);
  });

  it('answers nothing before it has run', () => {
    const search = new PathSearch(footGraph({ nodeCount: 2, edges: street(0, 1, 10) }));

    expect(search.secondsTo(0)).toBeNull();
    expect(search.pathTo(1)).toBeNull();
  });
});

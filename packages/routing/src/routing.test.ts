import {
  candidateNode,
  FINISH_NODE,
  secondsAtPace,
  START_NODE,
  travelModes,
  travelTimesSchema,
} from '@promenade/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildGraph, type GraphEdge, type PedestrianGraph } from './graph.ts';
import { type Endpoint, timeAtPace } from './ports.ts';
import { createRouting } from './routing.ts';
import { PathSearch } from './search.ts';
import { buildSparseMatrix, computeSparseMatrix, storedSeconds } from './sparse-matrix.ts';
import { indices, streetsArbitrary } from './testing/streets.ts';

const street = (a: number, b: number, deciseconds: number, stairs = false): GraphEdge[] => [
  { from: a, to: b, deciseconds, stairs },
  { from: b, to: a, deciseconds, stairs },
];

/**
 * A town of six nodes. 0 – 1 – 2 are 10 s apart; 2 – 3 is a stairway of 9.5 s
 * with a way round through 4 that takes a minute; and from 5 a one-way passage
 * of 5 s leads to 0, so that 5 reaches the town and nothing reaches 5.
 *
 * Places stand at nodes 0, 3, 5 and 1, and the walking cut-off is a minute.
 */
const graph = buildGraph({
  travelMode: 'foot',
  nodeCount: 6,
  edges: [
    ...street(0, 1, 100),
    ...street(1, 2, 100),
    ...street(2, 3, 95, true),
    ...street(2, 4, 300),
    ...street(4, 3, 300),
    { from: 5, to: 0, deciseconds: 50, stairs: false },
  ],
});
const matrix = computeSparseMatrix(graph, [0, 3, 5, 1], 60);
const { travelTimes, paths } = createRouting({ graph, matrix });

const place = (index: number): Endpoint => ({ type: 'place', place: index });
const node = (index: number): Endpoint => ({ type: 'node', node: index });
const onFoot = { travelMode: 'foot', avoidStairs: false } as const;
const roundStairs = { travelMode: 'foot', avoidStairs: true } as const;

describe('the travel-times port: one pair', () => {
  it('reads the time between two Places from the sparse matrix', () => {
    expect(travelTimes.between({ ...onFoot, from: place(0), to: place(1) })).toEqual({
      outcome: 'time',
      seconds: 30,
    });
    expect(travelTimes.between({ ...onFoot, from: place(3), to: place(1) })).toEqual({
      outcome: 'time',
      seconds: 20,
    });
  });

  it('does not search for two Places: what the matrix stores is the answer', () => {
    const stored = buildSparseMatrix({
      travelMode: 'foot',
      placeNode: [0, 3],
      cutOffSeconds: 60,
      pairs: [
        { from: 0, to: 1, seconds: 31, secondsNoStairs: null },
        { from: 1, to: 0, seconds: 31, secondsNoStairs: null },
      ],
    });
    const port = createRouting({ graph, matrix: stored }).travelTimes;

    expect(port.between({ ...onFoot, from: place(0), to: place(1) })).toEqual({
      outcome: 'time',
      seconds: 31,
    });
  });

  it('a pair with no stored time and no path returns "no path"', () => {
    // Nothing reaches node 5, where Place 2 stands.
    expect(travelTimes.between({ ...onFoot, from: place(0), to: place(2) })).toEqual({
      outcome: 'no-path',
    });
    expect(travelTimes.between({ ...onFoot, from: node(4), to: node(5) })).toEqual({
      outcome: 'no-path',
    });
  });

  it('on a one-way passage answers for each direction on its own, as a search between the nodes does', () => {
    // Place 2 stands at node 5, where the passage to node 0 — and to Place 0 — starts.
    const along = { outcome: 'time', seconds: 5 };
    const against = { outcome: 'no-path' };

    expect(travelTimes.between({ ...onFoot, from: place(2), to: place(0) })).toEqual(along);
    expect(travelTimes.between({ ...onFoot, from: node(5), to: node(0) })).toEqual(along);
    expect(travelTimes.between({ ...onFoot, from: place(0), to: place(2) })).toEqual(against);
    expect(travelTimes.between({ ...onFoot, from: node(0), to: node(5) })).toEqual(against);
  });

  it('answers the same for two Places as for the nodes they stand at, whatever the pair', () => {
    for (const from of indices(matrix.placeCount)) {
      for (const to of indices(matrix.placeCount)) {
        for (const query of [onFoot, roundStairs]) {
          expect(travelTimes.between({ ...query, from: place(from), to: place(to) })).toEqual(
            travelTimes.between({
              ...query,
              from: node(matrix.placeNode[from] ?? -1),
              to: node(matrix.placeNode[to] ?? -1),
            }),
          );
        }
      }
    }
  });

  it('a pair beyond the walking cut-off is "no path", for Places and for any node alike', () => {
    // Round the stairs, 0 → 3 takes 80 s: more than the minute of the cut-off.
    expect(travelTimes.between({ ...roundStairs, from: place(0), to: place(1) })).toEqual({
      outcome: 'no-path',
    });
    expect(travelTimes.between({ ...roundStairs, from: node(0), to: node(3) })).toEqual({
      outcome: 'no-path',
    });
    expect(travelTimes.between({ ...roundStairs, from: node(1), to: node(3) })).toEqual({
      outcome: 'no-path',
    });
    expect(travelTimes.between({ ...roundStairs, from: node(2), to: node(3) })).toEqual({
      outcome: 'time',
      seconds: 60,
    });
  });

  it('searches on demand from a node that is no Place', () => {
    expect(travelTimes.between({ ...onFoot, from: node(4), to: place(1) })).toEqual({
      outcome: 'time',
      seconds: 30,
    });
    expect(travelTimes.between({ ...onFoot, from: place(3), to: node(4) })).toEqual({
      outcome: 'time',
      seconds: 40,
    });
    expect(travelTimes.between({ ...onFoot, from: node(5), to: node(2) })).toEqual({
      outcome: 'time',
      seconds: 25,
    });
  });

  it('is zero from a point to itself', () => {
    expect(travelTimes.between({ ...onFoot, from: place(2), to: place(2) })).toEqual({
      outcome: 'time',
      seconds: 0,
    });
    expect(travelTimes.between({ ...roundStairs, from: node(4), to: node(4) })).toEqual({
      outcome: 'time',
      seconds: 0,
    });
  });

  it.each([place(4), place(-1), node(6), node(-1)])(
    'refuses %o, which is no point of the city',
    (nowhere) => {
      expect(() => travelTimes.between({ ...onFoot, from: place(0), to: nowhere })).toThrow(
        RangeError,
      );
      expect(() => paths.path({ ...onFoot, from: nowhere, to: place(0) })).toThrow(RangeError);
    },
  );
});

describe('the travel-times port: the matrix of a planning problem', () => {
  const problem = {
    start: node(4),
    finish: node(5),
    candidates: [place(0), place(1), place(3), node(2)],
  };
  const [START, FINISH, P0, P1, P3, N2] = [
    START_NODE,
    FINISH_NODE,
    candidateNode(0),
    candidateNode(1),
    candidateNode(2),
    candidateNode(3),
  ];

  it('has the start at index 0, the finish at 1 and the candidates after them', () => {
    const answer = travelTimes.amongProblemNodes({ ...onFoot, ...problem });

    expect(answer).toEqual({
      outcome: 'matrix',
      travel: {
        avoidsStairs: false,
        seconds: [
          //   start finish  P0    P1    P3    N2
          /* start  */ [0, null, 50, 30, 40, 30],
          /* finish */ [55, 0, 5, 35, 15, 25],
          /* P0     */ [50, null, 0, 30, 10, 20],
          /* P1     */ [30, null, 30, 0, 20, 10],
          /* P3     */ [40, null, 10, 20, 0, 10],
          /* N2     */ [30, null, 20, 10, 10, 0],
        ],
      },
    });
    expect([START, FINISH, P0, P1, P3, N2]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('times a Place that stands in the problem twice, as a Place and as the Place of a Break, the same from both', () => {
    const twice = { start: node(4), finish: node(5), candidates: [place(0), place(1), place(0)] };
    const answer = travelTimes.amongProblemNodes({ ...onFoot, ...twice });
    if (answer.outcome !== 'matrix') throw new Error('The walk is served.');
    const { seconds } = answer.travel;
    const [first, other, again] = [candidateNode(0), candidateNode(1), candidateNode(2)];

    expect(seconds[first]?.[again]).toBe(0);
    expect(seconds[again]?.[first]).toBe(0);
    expect(seconds[again]).toEqual(
      seconds[first]?.map((time, index) => (index === again ? 0 : time)),
    );
    expect(seconds[other]?.[again]).toBe(seconds[other]?.[first]);
  });

  it('holds for every pair of Places what the matrix of the city stores, read pair by pair', () => {
    const placeNumbers = [0, 1, 2, 3];
    for (const avoidStairs of [false, true]) {
      const answer = travelTimes.amongProblemNodes({
        ...(avoidStairs ? roundStairs : onFoot),
        start: node(4),
        finish: node(5),
        candidates: placeNumbers.map(place),
      });
      if (answer.outcome !== 'matrix') throw new Error('The walk is served.');

      placeNumbers.forEach((from, fromIndex) => {
        placeNumbers.forEach((to, toIndex) => {
          expect(answer.travel.seconds[candidateNode(fromIndex)]?.[candidateNode(toIndex)]).toBe(
            storedSeconds(matrix, from, to, avoidStairs),
          );
        });
      });
    }
  });

  it('is a matrix the planning problem accepts', () => {
    const answer = travelTimes.amongProblemNodes({ ...roundStairs, ...problem });

    expect(answer.outcome).toBe('matrix');
    if (answer.outcome !== 'matrix') return;
    expect(travelTimesSchema.safeParse(answer.travel).success).toBe(true);
    expect(answer.travel.avoidsStairs).toBe(true);
  });

  it('searches the walk between the start and the finish beyond the cut-off, as far as the budget', () => {
    // Round the stairs, node 0 → node 3 is 80 s, beyond the cut-off of a minute.
    const far = { ...roundStairs, start: node(0), finish: node(3), candidates: [place(1)] };
    const cutOff = travelTimes.amongProblemNodes(far);
    const withinBudget = travelTimes.amongProblemNodes({ ...far, startToFinishLimitSeconds: 120 });
    const belowTheWalk = travelTimes.amongProblemNodes({ ...far, startToFinishLimitSeconds: 70 });
    if (
      cutOff.outcome !== 'matrix' ||
      withinBudget.outcome !== 'matrix' ||
      belowTheWalk.outcome !== 'matrix'
    ) {
      throw new Error('The walk is served.');
    }

    expect(cutOff.travel.seconds[START]?.[FINISH]).toBeNull();
    expect(withinBudget.travel.seconds[START]?.[FINISH]).toBe(80);
    expect(withinBudget.travel.seconds[FINISH]?.[START]).toBe(80);
    expect(belowTheWalk.travel.seconds[START]?.[FINISH]).toBeNull();
    // A candidate is still reached within the cut-off only, as the matrix reaches a Place.
    expect(withinBudget.travel.seconds[START]?.[candidateNode(0)]).toBeNull();
  });

  it('searches the walks from the start and to the finish as far as the budget, where asked and the ends lie apart', () => {
    // Round the stairs: node 0 → node 3 is 80 s, node 1 → node 3 is 70 s, node 0 → node 4 is 50 s.
    const far = {
      ...roundStairs,
      start: node(0),
      finish: node(3),
      candidates: [place(1), place(3), node(4)],
    };
    const [AT_FINISH, AT_1, AT_4] = [candidateNode(0), candidateNode(1), candidateNode(2)];
    const matrixOf = (more: {
      startToFinishLimitSeconds?: number;
      endsAsFarAsTheLimit?: boolean;
    }) => {
      const answer = travelTimes.amongProblemNodes({ ...far, ...more });
      if (answer.outcome !== 'matrix') throw new Error('The walk is served.');
      return answer.travel.seconds;
    };

    const asked = matrixOf({ startToFinishLimitSeconds: 120, endsAsFarAsTheLimit: true });
    expect(asked[START]?.[AT_FINISH]).toBe(80);
    expect(asked[AT_1]?.[FINISH]).toBe(70);
    expect(asked[START]?.[FINISH]).toBe(80);
    // Within the cut-off the times are those of the cut-off.
    expect(asked[START]?.[AT_4]).toBe(50);
    expect(asked[AT_4]?.[FINISH]).toBe(30);

    // Not asked: the walks from the start and to the finish stop at the cut-off.
    const notAsked = matrixOf({ startToFinishLimitSeconds: 120 });
    expect(notAsked[START]?.[AT_FINISH]).toBeNull();
    expect(notAsked[AT_1]?.[FINISH]).toBeNull();
    // Asked, they go no farther than the budget.
    const short = matrixOf({ startToFinishLimitSeconds: 75, endsAsFarAsTheLimit: true });
    expect(short[START]?.[AT_FINISH]).toBeNull();
    expect(short[AT_1]?.[FINISH]).toBe(70);
    // Asked of ends the cut-off joins, nothing changes.
    const near = { ...onFoot, start: node(0), finish: node(3), candidates: [place(0), node(4)] };
    expect(
      travelTimes.amongProblemNodes({
        ...near,
        startToFinishLimitSeconds: 120,
        endsAsFarAsTheLimit: true,
      }),
    ).toEqual(travelTimes.amongProblemNodes({ ...near, startToFinishLimitSeconds: 120 }));
  });

  it('avoids stairs in the stored times and in the searched ones', () => {
    const answer = travelTimes.amongProblemNodes({ ...roundStairs, ...problem });
    if (answer.outcome !== 'matrix') throw new Error('The walk is served.');
    const { seconds } = answer.travel;

    // Stored: Place 0 → Place 1 has no way round the stairs within the cut-off.
    expect(seconds[P0]?.[P1]).toBeNull();
    expect(seconds[P0]?.[P3]).toBe(10);
    // Searched: from the start at node 4 to Place 1 at node 3 no stairs lie on the way…
    expect(seconds[START]?.[P1]).toBe(30);
    // …and node 2 → node 3 round the stairs is the whole minute.
    expect(seconds[N2]?.[P1]).toBe(60);
    expect(seconds[P1]?.[N2]).toBe(60);
  });

  it('times a walk towards the finish along the streets that lead to it, not from it', () => {
    const answer = travelTimes.amongProblemNodes({ ...onFoot, ...problem });
    if (answer.outcome !== 'matrix') throw new Error('The walk is served.');
    const { seconds } = answer.travel;

    // The passage 5 → 0 is one-way: the finish reaches the town, the town does not reach it.
    expect(seconds[FINISH]?.[P0]).toBe(5);
    expect(seconds[P0]?.[FINISH]).toBeNull();
    expect(seconds[START]?.[FINISH]).toBeNull();
    expect(seconds[FINISH]?.[START]).toBe(55);
  });

  it('takes the times between two Places from the sparse matrix', () => {
    const stored = buildSparseMatrix({
      travelMode: 'foot',
      placeNode: [0, 3],
      cutOffSeconds: 60,
      pairs: [
        { from: 0, to: 1, seconds: 31, secondsNoStairs: null },
        { from: 1, to: 0, seconds: 33, secondsNoStairs: 44 },
      ],
    });
    const port = createRouting({ graph, matrix: stored }).travelTimes;
    const query = { start: node(1), finish: node(1), candidates: [place(0), place(1)] };

    expect(port.amongProblemNodes({ ...onFoot, ...query })).toEqual({
      outcome: 'matrix',
      travel: {
        avoidsStairs: false,
        seconds: [
          [0, 0, 10, 20],
          [0, 0, 10, 20],
          [10, 10, 0, 31],
          [20, 20, 33, 0],
        ],
      },
    });
    expect(port.amongProblemNodes({ ...roundStairs, ...query })).toMatchObject({
      travel: {
        seconds: [
          [0, 0, 10, null],
          [0, 0, 10, null],
          [10, 10, 0, null],
          [null, null, 44, 0],
        ],
      },
    });
  });

  it('gives a problem with no candidate its start and its finish alone', () => {
    expect(
      travelTimes.amongProblemNodes({
        ...onFoot,
        start: place(0),
        finish: place(3),
        candidates: [],
      }),
    ).toEqual({
      outcome: 'matrix',
      travel: {
        avoidsStairs: false,
        seconds: [
          [0, 10],
          [10, 0],
        ],
      },
    });
  });

  it('agrees with a search between every two of its points, whatever the town', () => {
    const townArbitrary = streetsArbitrary({ twoWay: false }).chain((streets) => {
      const anyNode = fc.integer({ min: 0, max: streets.nodeCount - 1 });
      return fc.record({
        streets: fc.constant(streets),
        placeNode: fc.array(anyNode, { minLength: 1, maxLength: 5 }),
        start: anyNode,
        finish: anyNode,
        extra: fc.array(anyNode, { maxLength: 2 }),
        cutOffSeconds: fc.integer({ min: 0, max: 60 }),
        avoidStairs: fc.boolean(),
      });
    });

    fc.assert(
      fc.property(townArbitrary, (town) => {
        const { placeNode, cutOffSeconds, avoidStairs } = town;
        const built = buildGraph({ travelMode: 'foot', ...town.streets });
        const port = createRouting({
          graph: built,
          matrix: computeSparseMatrix(built, placeNode, cutOffSeconds),
        }).travelTimes;
        const candidates = [...indices(placeNode.length).map(place), ...town.extra.map(node)];
        const points = [node(town.start), node(town.finish), ...candidates];
        const answer = port.amongProblemNodes({
          travelMode: 'foot',
          avoidStairs,
          start: node(town.start),
          finish: node(town.finish),
          candidates,
        });
        if (answer.outcome !== 'matrix') throw new Error('The walk is served.');

        const nodeOf = (point: Endpoint): number =>
          point.type === 'node' ? point.node : (placeNode[point.place] ?? -1);
        const walk = (from: number, to: number, stairsFree: boolean): number | null =>
          searchedWithin(built, from, to, stairsFree, cutOffSeconds);

        points.forEach((from, row) => {
          points.forEach((to, column) => {
            const seconds = answer.travel.seconds[row]?.[column];
            if (row === column) {
              expect(seconds).toBe(0);
              return;
            }

            // Stored or searched for, a pair answers as the search between its nodes does.
            expect(seconds).toBe(walk(nodeOf(from), nodeOf(to), avoidStairs));
          });
        });
      }),
    );
  });
});

function searchedWithin(
  searchedGraph: PedestrianGraph,
  from: number,
  to: number,
  avoidStairs: boolean,
  cutOffSeconds: number,
): number | null {
  const search = new PathSearch(searchedGraph);
  search.run(from, { avoidStairs, cutOffSeconds, until: null });
  return search.secondsTo(to);
}

describe('the paths port', () => {
  it('gives the nodes of the walk from one point to another, and its time', () => {
    expect(paths.path({ ...onFoot, from: place(0), to: place(1) })).toEqual({
      outcome: 'path',
      seconds: 30,
      nodes: [0, 1, 2, 3],
    });
    expect(paths.path({ ...onFoot, from: node(5), to: place(3) })).toEqual({
      outcome: 'path',
      seconds: 15,
      nodes: [5, 0, 1],
    });
  });

  it('goes round the stairs when they are to be avoided', () => {
    expect(paths.path({ ...roundStairs, from: node(2), to: place(1) })).toEqual({
      outcome: 'path',
      seconds: 60,
      nodes: [2, 4, 3],
    });
  });

  it('is a walk of one node and no time from a point to itself', () => {
    expect(paths.path({ ...onFoot, from: place(1), to: node(3) })).toEqual({
      outcome: 'path',
      seconds: 0,
      nodes: [3],
    });
  });

  it('returns "no path" where there is none, and beyond the walking cut-off', () => {
    expect(paths.path({ ...onFoot, from: place(0), to: place(2) })).toEqual({ outcome: 'no-path' });
    expect(paths.path({ ...roundStairs, from: place(0), to: place(1) })).toEqual({
      outcome: 'no-path',
    });
  });

  it('searches as far as asked where that is beyond the cut-off, and finds the same path within it', () => {
    // Round the stairs, Place 0 → Place 1 is 80 s: beyond the cut-off of a minute.
    const beyond = { ...roundStairs, from: place(0), to: place(1) };
    expect(paths.path({ ...beyond, farthestSeconds: 80 })).toEqual({
      outcome: 'path',
      seconds: 80,
      nodes: [0, 1, 2, 4, 3],
    });
    expect(paths.path({ ...beyond, farthestSeconds: 79 })).toEqual({ outcome: 'no-path' });
    // Nearer than the cut-off, the cut-off still holds.
    expect(paths.path({ ...onFoot, from: place(0), to: place(1), farthestSeconds: 10 })).toEqual(
      paths.path({ ...onFoot, from: place(0), to: place(1) }),
    );
  });

  it('takes as long as the travel-times port says, between any two nodes', () => {
    for (const from of indices(graph.nodeCount)) {
      for (const to of indices(graph.nodeCount)) {
        for (const query of [onFoot, roundStairs]) {
          const time = travelTimes.between({ ...query, from: node(from), to: node(to) });
          const path = paths.path({ ...query, from: node(from), to: node(to) });

          expect(path.outcome === 'path' ? path.seconds : null).toBe(
            time.outcome === 'time' ? time.seconds : null,
          );
        }
      }
    }
  });
});

describe('the Travel Mode of both ports', () => {
  it('is one of three, and only the walk is served', () => {
    expect(travelModes).toEqual(['foot', 'bicycle', 'car']);
  });

  it.each(['bicycle', 'car'] as const)('%s returns "mode not available"', (travelMode) => {
    const notAvailable = { outcome: 'mode-not-available', travelMode };
    const query = { travelMode, avoidStairs: false };

    expect(travelTimes.between({ ...query, from: place(0), to: place(1) })).toEqual(notAvailable);
    expect(
      travelTimes.amongProblemNodes({ ...query, start: node(0), finish: node(1), candidates: [] }),
    ).toEqual(notAvailable);
    expect(paths.path({ ...query, from: place(0), to: place(1) })).toEqual(notAvailable);
  });

  it('is the one the graph and the matrix were built for, and they must agree', () => {
    const cycling = buildGraph({ travelMode: 'bicycle', nodeCount: 6, edges: [] });

    expect(() => createRouting({ graph: cycling, matrix })).toThrow(RangeError);
  });

  it('a matrix whose Places stand at nodes the graph does not have is refused', () => {
    const small = buildGraph({ travelMode: 'foot', nodeCount: 5, edges: [] });

    expect(() => createRouting({ graph: small, matrix })).toThrow(RangeError);
  });
});

describe('pace', () => {
  it('scales a time by the one rounding rule of the contracts', () => {
    expect(timeAtPace({ outcome: 'time', seconds: 101 }, 125)).toEqual({
      outcome: 'time',
      seconds: 127,
    });
    expect(timeAtPace({ outcome: 'time', seconds: 101 }, 80)).toEqual({
      outcome: 'time',
      seconds: 81,
    });
  });

  it('agrees with secondsAtPace for every time and every pace', () => {
    fc.assert(
      fc.property(fc.nat(100_000), fc.integer({ min: 50, max: 200 }), (seconds, pacePercent) => {
        expect(timeAtPace({ outcome: 'time', seconds }, pacePercent)).toEqual({
          outcome: 'time',
          seconds: secondsAtPace(seconds, pacePercent),
        });
      }),
    );
  });

  it('leaves "no path" and "mode not available" as they are: neither becomes a time', () => {
    expect(timeAtPace({ outcome: 'no-path' }, 125)).toEqual({ outcome: 'no-path' });
    expect(timeAtPace({ outcome: 'mode-not-available', travelMode: 'car' }, 125)).toEqual({
      outcome: 'mode-not-available',
      travelMode: 'car',
    });
  });
});

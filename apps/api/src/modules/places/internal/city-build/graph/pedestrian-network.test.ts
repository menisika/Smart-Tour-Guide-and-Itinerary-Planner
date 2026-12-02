import type { Boundary } from '@promenade/contracts';
import {
  MAX_EDGE_DECISECONDS,
  NO_STAIRS_FREE_PATH,
  type PedestrianGraph,
  STAIRS_FLAG,
  storedSeconds,
  writeGraph,
  writeMatrix,
} from '@promenade/routing';
import { describe, expect, it } from 'vitest';

import type { NetworkPlace } from '../city-build.api.ts';
import { pointOfNode, writeNodeCoordinates } from './node-coordinates.ts';
import {
  buildPedestrianNetwork,
  DEFAULT_PEDESTRIAN_NETWORK_SETTINGS,
  type PedestrianNetwork,
  type PedestrianNetworkInput,
} from './pedestrian-network.ts';
import type { StreetExtract } from './street-extract.ts';
import type { WayTags } from './walkability.ts';

/**
 * The build of a network on streets drawn for one question each. The streets
 * lie on a sheet of metres whose corner is at the equator, where a metre east
 * and a metre north are the same fraction of a degree.
 */
const METERS_PER_DEGREE = 111_195.08;
const WEST = 10;

function at(eastMeters: number, northMeters: number) {
  return {
    latitude: northMeters / METERS_PER_DEGREE,
    longitude: WEST + eastMeters / METERS_PER_DEGREE,
  };
}

/** A square from the corner of the sheet, so many metres wide. */
function square(sideMeters: number): Boundary {
  const far = at(sideMeters, sideMeters);
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [WEST, 0],
          [far.longitude, 0],
          [far.longitude, far.latitude],
          [WEST, far.latitude],
          [WEST, 0],
        ],
      ],
    ],
  };
}

type DrawnNode = readonly [id: number, eastMeters: number, northMeters: number];
type DrawnWay = readonly [nodeIds: readonly number[], tags: WayTags];

function streets(nodes: readonly DrawnNode[], ways: readonly DrawnWay[]): StreetExtract {
  return {
    nodes: nodes.map(([id, east, north]) => ({ id, ...at(east, north) })),
    ways: ways.map(([nodeIds, tags], index) => ({ id: 1000 + index, nodeIds, tags })),
  };
}

function place(placeId: string, eastMeters: number, northMeters: number): NetworkPlace {
  return { placeId, location: at(eastMeters, northMeters) };
}

const footway = { highway: 'footway' };

function build(
  input: Pick<PedestrianNetworkInput, 'streets' | 'places'> & Partial<PedestrianNetworkInput>,
): PedestrianNetwork {
  return buildPedestrianNetwork({
    boundary: square(1000),
    marginMeters: 0,
    cutOffSeconds: 3600,
    settings: DEFAULT_PEDESTRIAN_NETWORK_SETTINGS,
    ...input,
  });
}

/** The edges of a graph as "from>to" with their cost and whether they are stairs. */
function edgesOf(graph: PedestrianGraph): Map<string, { cost: number; stairs: boolean }> {
  const edges = new Map<string, { cost: number; stairs: boolean }>();
  for (let node = 0; node < graph.nodeCount; node += 1) {
    for (let edge = graph.firstOut[node] ?? 0; edge < (graph.firstOut[node + 1] ?? 0); edge += 1) {
      edges.set(`${node}>${graph.head[edge]}`, {
        cost: graph.cost[edge] ?? -1,
        stairs: ((graph.flags[edge] ?? 0) & STAIRS_FLAG) !== 0,
      });
    }
  }
  return edges;
}

/** The east and north of every node of a network, in whole metres. */
function whereNodesAre(network: PedestrianNetwork): string[] {
  return Array.from({ length: network.nodes.nodeCount }, (_, node) => {
    const point = pointOfNode(network.nodes, node);
    return `${Math.round((point.longitude - WEST) * METERS_PER_DEGREE)},${Math.round(point.latitude * METERS_PER_DEGREE)}`;
  });
}

describe('the cost of a walk', () => {
  const street = streets(
    [
      [1, 100, 100],
      [2, 200, 100],
    ],
    [[[1, 2], footway]],
  );
  const ends = [place('west', 100, 100), place('east', 200, 100)];

  it('is whole deciseconds at normal pace, and the same both ways', () => {
    const network = build({ streets: street, places: ends });
    const edges = edgesOf(network.graph);

    // A hundred metres at 1.25 m/s take eighty seconds.
    expect(edges.get('0>1')).toEqual({ cost: 800, stairs: false });
    expect(edges.get('1>0')).toEqual({ cost: 800, stairs: false });
    expect(storedSeconds(network.matrix, 0, 1, false)).toBe(80);
    expect(storedSeconds(network.matrix, 1, 0, false)).toBe(80);
  });

  it('follows the walking speed of the settings', () => {
    const network = build({
      streets: street,
      places: ends,
      settings: { ...DEFAULT_PEDESTRIAN_NETWORK_SETTINGS, walkingMillimetersPerSecond: 1000 },
    });

    expect(storedSeconds(network.matrix, 0, 1, false)).toBe(100);
  });

  it('is of the walk, with its Travel Mode in both files', () => {
    const network = build({ streets: street, places: ends });

    expect(network.graph.travelMode).toBe('foot');
    expect(network.matrix.travelMode).toBe('foot');
    expect(network.matrix.cutOffSeconds).toBe(3600);
  });

  it('divides a stretch too long for one edge instead of cutting its cost down', () => {
    const network = build({
      streets: streets(
        [
          [1, 0, 500],
          [2, 10_000, 500],
        ],
        [[[1, 2], footway]],
      ),
      places: [place('west', 0, 500), place('east', 10_000, 500)],
      boundary: square(10_000),
      cutOffSeconds: 10_000,
    });

    // Ten kilometres are 80 000 deciseconds: two parts, one node between them.
    expect(network.summary.streetNodes).toBe(2);
    expect(network.graph.nodeCount).toBe(2 + 1 + 2);
    expect(whereNodesAre(network)[2]).toBe('5000,500');
    expect(Math.max(...network.graph.cost)).toBeLessThanOrEqual(MAX_EDGE_DECISECONDS);
    expect(storedSeconds(network.matrix, 0, 1, false)).toBe(8000);
  });
});

describe('the nodes of a network', () => {
  const nodes: DrawnNode[] = [
    [40, 100, 100],
    [7, 200, 100],
    [23, 300, 100],
    [15, 300, 200],
  ];
  const ways: DrawnWay[] = [
    [[40, 7, 23], footway],
    [[23, 15], { highway: 'residential' }],
  ];
  const places = [place('first', 300, 200), place('second', 100, 100)];

  it('are those of the map in ascending order of identifier, then the Places in their order', () => {
    const network = build({ streets: streets(nodes, ways), places });

    expect(whereNodesAre(network)).toEqual([
      '200,100', // 7
      '300,200', // 15
      '300,100', // 23
      '100,100', // 40
      '300,200', // the first Place
      '100,100', // the second
    ]);
    expect([...network.matrix.placeNode]).toEqual([4, 5]);
    expect(network.summary).toMatchObject({ streetNodes: 4, streetSegments: 3 });
  });

  it('do not depend on the order in which the extract lists its streets', () => {
    const one = build({ streets: streets(nodes, ways), places });
    const other = build({
      streets: streets(
        nodes.toReversed(),
        ways.toReversed().map(([nodeIds, tags]) => [nodeIds.toReversed(), tags]),
      ),
      places,
    });

    expect(writeGraph(other.graph)).toEqual(writeGraph(one.graph));
    expect(writeNodeCoordinates(other.nodes)).toEqual(writeNodeCoordinates(one.nodes));
    expect(writeMatrix(other.matrix)).toEqual(writeMatrix(one.matrix));
  });

  it('skip a stretch whose node the extract does not hold', () => {
    const network = build({
      streets: streets(
        [
          [1, 100, 100],
          [2, 200, 100],
        ],
        [[[1, 2, 3, 3, 2], footway]],
      ),
      places: [],
    });

    expect(network.summary).toMatchObject({ streetNodes: 2, streetSegments: 1 });
  });

  it('refuse an extract that holds a node twice', () => {
    expect(() =>
      build({
        streets: streets(
          [
            [1, 100, 100],
            [1, 200, 100],
          ],
          [[[1, 1], footway]],
        ),
        places: [],
      }),
    ).toThrow(RangeError);
  });
});

describe('the ways that become edges', () => {
  it('are the walked ones only', () => {
    const network = build({
      streets: streets(
        [
          [1, 100, 100],
          [2, 200, 100],
          [3, 200, 200],
          [4, 300, 200],
        ],
        [
          [[1, 2], footway],
          [[2, 3], { highway: 'motorway' }],
          [[3, 4], { highway: 'service', access: 'private' }],
        ],
      ),
      places: [],
    });

    expect(whereNodesAre(network)).toEqual(['100,100', '200,100']);
  });

  it('mark a stairway, and keep the times with and without stairs apart', () => {
    // A stairway straight up, and a ramp around it that is three times as long.
    const network = build({
      streets: streets(
        [
          [1, 100, 100],
          [2, 100, 200],
          [3, 200, 100],
          [4, 200, 200],
        ],
        [
          [[1, 2], { highway: 'steps' }],
          [[1, 3, 4, 2], footway],
        ],
      ),
      places: [place('foot', 100, 100), place('head', 100, 200)],
    });
    const edges = edgesOf(network.graph);

    expect(edges.get('0>1')).toEqual({ cost: 800, stairs: true });
    expect(edges.get('0>2')).toEqual({ cost: 800, stairs: false });
    expect(storedSeconds(network.matrix, 0, 1, false)).toBe(80);
    expect(storedSeconds(network.matrix, 0, 1, true)).toBe(240);
  });

  it('say "no path without stairs" where stairs are the only way', () => {
    const network = build({
      streets: streets(
        [
          [1, 100, 100],
          [2, 100, 200],
        ],
        [[[1, 2], { highway: 'steps' }]],
      ),
      places: [place('foot', 100, 100), place('head', 100, 200)],
    });

    expect(storedSeconds(network.matrix, 0, 1, false)).toBe(80);
    expect(storedSeconds(network.matrix, 0, 1, true)).toBeNull();
    expect(network.matrix.secondsNoStairs[0]).toBe(NO_STAIRS_FREE_PATH);
  });

  it('count two ways over the same two nodes once, as stairs only when both are', () => {
    const nodes: DrawnNode[] = [
      [1, 100, 100],
      [2, 100, 200],
    ];
    const both = build({
      streets: streets(nodes, [
        [[1, 2], { highway: 'steps' }],
        [[2, 1], footway],
      ]),
      places: [],
    });
    const stairsTwice = build({
      streets: streets(nodes, [
        [[1, 2], { highway: 'steps' }],
        [[2, 1], { highway: 'steps' }],
      ]),
      places: [],
    });

    expect([...edgesOf(both.graph)]).toEqual([
      ['0>1', { cost: 800, stairs: false }],
      ['1>0', { cost: 800, stairs: false }],
    ]);
    expect(edgesOf(stairsTwice.graph).get('0>1')).toEqual({ cost: 800, stairs: true });
    expect(both.summary.streetSegments).toBe(1);
  });
});

describe('the cut of a graph', () => {
  // A street inside a square of a kilometre, and a loop that leaves the square
  // to the south, runs 150 m outside it and comes back to a far corner.
  const town = streets(
    [
      [1, 100, 100],
      [2, 400, 100],
      [3, 400, -150],
      [4, 800, -150],
      [5, 800, 100],
      [6, 800, -600],
    ],
    [
      [[1, 2], footway],
      [[2, 3, 4, 5], { highway: 'track' }],
      [[4, 6], { highway: 'track' }],
    ],
  );
  const places = [place('near', 100, 100), place('far', 800, 100)];

  it('keeps what lies within the margin of the city and nothing beyond', () => {
    const network = build({ streets: town, places, marginMeters: 200 });

    expect(whereNodesAre(network).slice(0, 5)).toEqual([
      '100,100',
      '400,100',
      '400,-150',
      '800,-150',
      '800,100',
    ]);
    expect(network.summary).toMatchObject({ streetNodes: 5, segmentsOutsideTheArea: 1 });
    expect(storedSeconds(network.matrix, 0, 1, false)).toBe((300 + 250 + 400 + 250) / 1.25);
    expect(network.unreachablePlaces).toEqual([]);
  });

  it('loses the part that only a road outside the boundary joins, when cut at the boundary', () => {
    const network = build({
      streets: town,
      places,
      marginMeters: 0,
      settings: { ...DEFAULT_PEDESTRIAN_NETWORK_SETTINGS, snapLimitMeters: 100 },
    });

    expect(whereNodesAre(network).slice(0, 2)).toEqual(['100,100', '400,100']);
    expect(network.summary).toMatchObject({ streetNodes: 2, segmentsOutsideTheArea: 4 });
    expect(network.unreachablePlaces).toEqual([0, 1]);
  });
});

describe('the connected part of a graph', () => {
  it('is the largest: streets joined to nothing else are left out', () => {
    const network = build({
      streets: streets(
        [
          [1, 100, 100],
          [2, 200, 100],
          [3, 300, 100],
          [4, 600, 600],
          [5, 700, 600],
        ],
        [
          [[4, 5], footway],
          [[1, 2, 3], footway],
        ],
      ),
      places: [],
    });

    expect(whereNodesAre(network)).toEqual(['100,100', '200,100', '300,100']);
    expect(network.summary).toMatchObject({ streetNodes: 3, nodesApartFromTheRest: 2 });
  });

  it('is, of two of one size, the one with the lowest node', () => {
    const nodes: DrawnNode[] = [
      [8, 100, 100],
      [9, 200, 100],
      [2, 600, 600],
      [30, 700, 600],
    ];
    const ways: DrawnWay[] = [
      [[8, 9], footway],
      [[2, 30], footway],
    ];

    expect(whereNodesAre(build({ streets: streets(nodes, ways), places: [] }))).toEqual([
      '600,600',
      '700,600',
    ]);
    expect(
      whereNodesAre(build({ streets: streets(nodes.toReversed(), ways.toReversed()), places: [] })),
    ).toEqual(['600,600', '700,600']);
  });
});

describe('a Place in a network', () => {
  const street = streets(
    [
      [1, 100, 100],
      [2, 300, 100],
      [3, 500, 100],
    ],
    [[[1, 2, 3], footway]],
  );

  it('stands at a node of its own, joined to the nearest node by the straight walk', () => {
    // Fifty metres north of the middle node; the other stands on the last one.
    const network = build({
      streets: street,
      places: [place('off the street', 300, 150), place('on it', 500, 100)],
    });
    const edges = edgesOf(network.graph);

    expect(whereNodesAre(network).slice(3)).toEqual(['300,150', '500,100']);
    expect(edges.get('3>1')).toEqual({ cost: 400, stairs: false });
    expect(edges.get('1>3')).toEqual({ cost: 400, stairs: false });
    expect(edges.get('4>2')).toEqual({ cost: 0, stairs: false });
    // Forty seconds to the street and a hundred and sixty along it.
    expect(storedSeconds(network.matrix, 0, 1, false)).toBe(200);
    expect(network.summary.placesOffTheStreets).toEqual([]);
  });

  it('is joined to the lower of two nodes that are equally near', () => {
    const network = build({ streets: street, places: [place('between', 200, 100)] });

    expect(edgesOf(network.graph).has('3>0')).toBe(true);
    expect(edgesOf(network.graph).has('3>1')).toBe(false);
  });

  it('reaches nothing when no street is within the limit, and is reported', () => {
    const network = build({
      streets: street,
      places: [place('on the street', 100, 100), place('far', 300, 400), place('near', 300, 349)],
    });

    // 300 m from the street against a limit of 250 m; the third is 249 m away.
    expect(network.summary.placesOffTheStreets).toEqual([1]);
    expect(network.unreachablePlaces).toEqual([1]);
    expect(network.graph.firstOut[4 + 1]).toBe(network.graph.firstOut[4]);
    expect(whereNodesAre(network)[4]).toBe('300,400');
    expect(storedSeconds(network.matrix, 0, 1, false)).toBeNull();
    expect(storedSeconds(network.matrix, 0, 2, false)).toBe(Math.ceil((200 + 249) / 1.25));
  });

  it('is unreachable when every other Place is beyond the cut-off', () => {
    const network = build({
      streets: street,
      places: [place('west', 100, 100), place('middle', 300, 100), place('east', 500, 100)],
      cutOffSeconds: 159,
    });

    // A hundred and sixty seconds between neighbours.
    expect(network.unreachablePlaces).toEqual([0, 1, 2]);
    expect(
      build({ streets: street, places: [place('alone', 100, 100)] }).unreachablePlaces,
    ).toEqual([0]);
  });

  it('is unreachable in a city without a street', () => {
    const network = build({
      streets: { nodes: [], ways: [] },
      places: [place('one', 100, 100), place('other', 100, 100)],
    });

    expect(network.graph.nodeCount).toBe(2);
    expect(network.graph.edgeCount).toBe(0);
    expect(network.unreachablePlaces).toEqual([0, 1]);
  });
});

describe('the settings of a build', () => {
  const nothing = { streets: { nodes: [], ways: [] }, places: [] };

  it.each([
    { walkingMillimetersPerSecond: 0, snapLimitMeters: 250 },
    { walkingMillimetersPerSecond: 1250.5, snapLimitMeters: 250 },
    { walkingMillimetersPerSecond: 1250, snapLimitMeters: -1 },
    { walkingMillimetersPerSecond: 1250, snapLimitMeters: Number.NaN },
    // A walk to the street that one edge cannot hold.
    { walkingMillimetersPerSecond: 1250, snapLimitMeters: 10_000 },
  ])('are refused when they are none: %o', (settings) => {
    expect(() => build({ ...nothing, settings })).toThrow(RangeError);
  });

  it('refuse a cut-off the matrix cannot hold', () => {
    expect(() => build({ ...nothing, cutOffSeconds: 70_000 })).toThrow(RangeError);
  });
});

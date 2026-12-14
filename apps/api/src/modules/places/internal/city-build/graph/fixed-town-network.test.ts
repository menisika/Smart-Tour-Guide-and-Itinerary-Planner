import { join } from 'node:path';

import type { City, CityBlob } from '@promenade/contracts';
import {
  createRouting,
  type PedestrianGraph,
  readGraph,
  readMatrix,
  type SparseMatrix,
  STAIRS_FLAG,
  storedSeconds,
} from '@promenade/routing';
import { describe, expect, it } from 'vitest';

import { InMemoryObjectStore } from '../../../../../ports/object-store/testing/in-memory-object-store.ts';
import { readSeed } from '../../seed/seed-files.ts';
import type { CityNetworkOutcome, NetworkPlace } from '../city-build.api.ts';
import { degreesE7, type NodeCoordinates, readNodeCoordinates } from '@promenade/geo';
import {
  DEFAULT_PEDESTRIAN_NETWORK_SETTINGS,
  type PedestrianNetworkSettings,
} from './pedestrian-network.ts';
import { PedestrianNetworkBuilder } from './pedestrian-network-builder.ts';
import type { StreetExtract, StreetWay } from './street-extract.ts';
import { StreetExtractFile } from './street-extract-file.ts';
import { footAccess } from './walkability.ts';

/**
 * The network of the fixed town (ADR-0027, point 11): its hand-drawn streets
 * in `apps/api/fixtures/small-fixed-city/streets` and the Places of its seed,
 * built as a job builds them — through the builder, into an object store —
 * and read back with the reader of `routing`.
 *
 * The town is data. This file names its Places by the keys of the seed and
 * finds its streets by what the extract says of them, never by a name.
 */
const townDir = join(import.meta.dirname, '../../../../../../fixtures/small-fixed-city');

const seed = await readSeed(join(townDir, 'seed'));
const [onlyCity] = seed.cities;
if (onlyCity === undefined) throw new Error('The seed holds no city.');
const town: City = onlyCity;

const places: NetworkPlace[] = seed.places.map((place) => ({
  placeId: place.key,
  location: place.location,
}));
const drawn = await new StreetExtractFile(join(townDir, 'streets/streets.osm.json')).streetsOf();

/** A cut-off no walk across the town reaches. */
const ACROSS_TOWN_SECONDS = 3600;

interface BuiltTown extends CityNetworkOutcome {
  readonly files: InMemoryObjectStore;
  readonly graph: CityBlob;
  readonly graphBytes: Uint8Array;
  readonly nodesBytes: Uint8Array;
  readonly matrixBytes: Uint8Array;
  readonly pedestrianGraph: PedestrianGraph;
  readonly coordinates: NodeCoordinates;
  readonly sparseMatrix: SparseMatrix;
}

async function buildTown(
  options: {
    readonly streets?: StreetExtract;
    readonly city?: City;
    readonly cutOffSeconds?: number;
    readonly settings?: PedestrianNetworkSettings;
  } = {},
): Promise<BuiltTown> {
  const files = new InMemoryObjectStore();
  const builder = new PedestrianNetworkBuilder(
    files,
    {
      streetsOf: () => Promise.resolve(options.streets ?? drawn),
      identityOf: () => Promise.resolve('the streets drawn by hand'),
    },
    options.settings,
  );
  const built = await builder.buildNetwork({
    city: options.city ?? town,
    travelMode: 'foot',
    places,
    cutOffSeconds: options.cutOffSeconds ?? ACROSS_TOWN_SECONDS,
  });
  if (built.outcome !== 'built') throw new Error(`The town was not built: ${built.outcome}.`);

  const bytesOf = async (blob: CityBlob): Promise<Uint8Array> => {
    const stored = await files.get(blob);
    if (stored === null) throw new Error(`The store holds no ${blob.key}.`);
    return stored.content;
  };
  const graphBytes = await bytesOf(built.graph);
  const nodesBytes = await bytesOf(built.nodes);
  const matrixBytes = await bytesOf(built.matrix);
  const pedestrianGraph = readGraph(graphBytes, 'foot');

  return {
    ...built,
    files,
    graphBytes,
    nodesBytes,
    matrixBytes,
    pedestrianGraph,
    coordinates: readNodeCoordinates(nodesBytes, pedestrianGraph.nodeCount),
    sparseMatrix: readMatrix(matrixBytes, 'foot'),
  };
}

function indexOfPlace(key: string): number {
  const index = places.findIndex((place) => place.placeId === key);
  if (index < 0) throw new Error(`The seed holds no Place "${key}".`);
  return index;
}

function secondsBetween(built: BuiltTown, from: string, to: string, avoidStairs = false) {
  return storedSeconds(built.sparseMatrix, indexOfPlace(from), indexOfPlace(to), avoidStairs);
}

/** The ways of the extract that say this of themselves; at least one, or the test is void. */
function waysThat(streets: StreetExtract, says: (way: StreetWay) => boolean): StreetWay[] {
  const found = streets.ways.filter(says);
  if (found.length === 0) throw new Error('The extract holds no such way.');
  return found;
}

/** The extract with some of its ways saying something else. */
function redrawn(change: (way: StreetWay) => StreetWay): StreetExtract {
  return { nodes: drawn.nodes, ways: drawn.ways.map(change) };
}

/** The node of the graph that stands where a node of the map does, or -1. */
function graphNodeOf(built: BuiltTown, mapNodeId: number): number {
  const mapNode = drawn.nodes.find((node) => node.id === mapNodeId);
  if (mapNode === undefined) throw new Error(`The extract holds no node ${mapNodeId}.`);

  const latitude = degreesE7(mapNode.latitude);
  const longitude = degreesE7(mapNode.longitude);
  // The nodes of the streets come first; a Place may stand on the same spot after them.
  for (let node = 0; node < built.coordinates.nodeCount; node += 1) {
    if (
      built.coordinates.latitudeE7[node] === latitude &&
      built.coordinates.longitudeE7[node] === longitude
    ) {
      return node;
    }
  }
  return -1;
}

/** The flags of the edge between two nodes of the graph, or `null` when there is none. */
function edgeFlags(graph: PedestrianGraph, from: number, to: number): number | null {
  for (let edge = graph.firstOut[from] ?? 0; edge < (graph.firstOut[from + 1] ?? 0); edge += 1) {
    if (graph.head[edge] === to) return graph.flags[edge] ?? 0;
  }
  return null;
}

/** How many nodes a walk from the first node reaches, itself included. */
function reachedFromFirstNode(graph: PedestrianGraph): number {
  const seen = new Uint8Array(graph.nodeCount);
  const queue = [0];
  seen[0] = 1;
  let reached = 0;
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    reached += 1;
    for (let edge = graph.firstOut[node] ?? 0; edge < (graph.firstOut[node + 1] ?? 0); edge += 1) {
      const next = graph.head[edge] ?? 0;
      if (seen[next] === 0) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return reached;
}

const whole = await buildTown();

describe('the network of the fixed town', () => {
  it('is one connected graph', () => {
    expect(whole.pedestrianGraph.nodeCount).toBeGreaterThan(places.length);
    expect(reachedFromFirstNode(whole.pedestrianGraph)).toBe(whole.pedestrianGraph.nodeCount);
  });

  it('lets every Place reach every other within a cut-off that spans the town', () => {
    expect(whole.unreachablePlaceIds).toEqual([]);
    expect(whole.sparseMatrix.placeCount).toBe(places.length);
    expect(whole.sparseMatrix.pairCount).toBe(places.length * (places.length - 1));
    for (const from of places) {
      for (const to of places) {
        expect(secondsBetween(whole, from.placeId, to.placeId)).not.toBeNull();
      }
    }
  });

  it('lists the Places that reach no other within a short cut-off, and only those', async () => {
    const short = await buildTown({ cutOffSeconds: 120 });
    const withoutAPair = places
      .filter(
        (_, index) =>
          short.sparseMatrix.firstPair[index] === short.sparseMatrix.firstPair[index + 1],
      )
      .map((place) => place.placeId)
      .sort();

    expect(short.unreachablePlaceIds).toEqual(withoutAPair);
    // The viewpoint stands alone at the far end of the park; the bakery is in the middle of town.
    expect(short.unreachablePlaceIds).toContain('viewpoint');
    expect(short.unreachablePlaceIds).not.toContain('bakery');
    expect(short.sparseMatrix.cutOffSeconds).toBe(120);
    expect(Math.max(...short.sparseMatrix.seconds)).toBeLessThanOrEqual(120);
  });

  it('gives the same bytes when it is built again', async () => {
    const again = await buildTown();

    expect(again.graph).toEqual(whole.graph);
    expect(again.nodes).toEqual(whole.nodes);
    expect(again.matrix).toEqual(whole.matrix);
    expect(again.graphBytes).toEqual(whole.graphBytes);
    expect(again.nodesBytes).toEqual(whole.nodesBytes);
    expect(again.matrixBytes).toEqual(whole.matrixBytes);
  });

  it('gives the same bytes whatever the order of the extract', async () => {
    const shuffled = await buildTown({
      streets: {
        nodes: drawn.nodes.toReversed(),
        ways: drawn.ways.toReversed().map((way) => ({ ...way, nodeIds: way.nodeIds.toReversed() })),
      },
    });

    expect(shuffled.graph.sha256).toBe(whole.graph.sha256);
    expect(shuffled.nodes.sha256).toBe(whole.nodes.sha256);
    expect(shuffled.matrix.sha256).toBe(whole.matrix.sha256);
  });

  it('writes each file once, by the hash of its content, into the private bucket', async () => {
    expect(whole.files.writes).toBe(3);
    for (const [blob, extension] of [
      [whole.graph, 'pgr'],
      [whole.nodes, 'pgn'],
      [whole.matrix, 'pmx'],
    ] as const) {
      expect(blob.bucket).toBe('private');
      expect(blob.key.endsWith(`/${blob.sha256}.${extension}`)).toBe(true);
      expect((await whole.files.head(blob))?.size).toBe(blob.size);
    }
    expect(new TextDecoder().decode(whole.graphBytes.subarray(0, 4))).toBe('PGR1');
    expect(new TextDecoder().decode(whole.nodesBytes.subarray(0, 4))).toBe('PGN1');
    expect(new TextDecoder().decode(whole.matrixBytes.subarray(0, 4))).toBe('PMX1');
  });

  it('puts every Place at a node that stands where the Place does', () => {
    places.forEach((place, index) => {
      const node = whole.sparseMatrix.placeNode[index] ?? -1;

      expect(whole.coordinates.latitudeE7[node]).toBe(degreesE7(place.location.latitude));
      expect(whole.coordinates.longitudeE7[node]).toBe(degreesE7(place.location.longitude));
    });
  });
});

describe('what the walkability rules decide in the fixed town', () => {
  it.each([
    ['a wide road', (way: StreetWay) => way.tags['highway'] === 'trunk'],
    ['a motorway', (way: StreetWay) => way.tags['highway'] === 'motorway'],
    ['a private lane', (way: StreetWay) => way.tags['access'] === 'private'],
    [
      'a cycleway for bicycles alone',
      (way: StreetWay) => way.tags['highway'] === 'cycleway' && way.tags['foot'] === undefined,
    ],
  ])('%s is not walked', (_, says) => {
    for (const way of waysThat(drawn, says)) {
      expect(footAccess(way.tags)).toBeNull();
      for (let index = 1; index < way.nodeIds.length; index += 1) {
        const from = graphNodeOf(whole, way.nodeIds[index - 1] ?? 0);
        const to = graphNodeOf(whole, way.nodeIds[index] ?? 0);

        expect(from < 0 || to < 0 || edgeFlags(whole.pedestrianGraph, from, to) === null).toBe(
          true,
        );
      }
    }
  });

  it('the wide road is crossed where a crossing is drawn over it, and nowhere else', () => {
    const crossings = waysThat(drawn, (way) => way.tags['footway'] === 'crossing');
    const onACrossing = new Set(crossings.flatMap((way) => way.nodeIds));
    const [road] = waysThat(drawn, (way) => way.tags['highway'] === 'trunk');
    const shared = (road?.nodeIds ?? []).filter((id) => onACrossing.has(id));

    expect(shared.length).toBeGreaterThan(0);
    for (const id of road?.nodeIds ?? []) {
      expect(graphNodeOf(whole, id) >= 0).toBe(onACrossing.has(id));
    }

    // The tavern is south of the road and the cinema north of it: the walk goes over the crossing.
    const routing = createRouting({ graph: whole.pedestrianGraph, matrix: whole.sparseMatrix });
    const walk = routing.paths.path({
      travelMode: 'foot',
      avoidStairs: true,
      from: { type: 'place', place: indexOfPlace('tavern') },
      to: { type: 'place', place: indexOfPlace('cinema') },
    });
    if (walk.outcome !== 'path') throw new Error(`No walk: ${walk.outcome}.`);

    expect(walk.nodes.some((node) => shared.some((id) => graphNodeOf(whole, id) === node))).toBe(
      true,
    );
  });

  it('a stairway is an edge marked as stairs, and a walk can go round it', () => {
    for (const way of waysThat(drawn, (one) => one.tags['highway'] === 'steps')) {
      const from = graphNodeOf(whole, way.nodeIds[0] ?? 0);
      const to = graphNodeOf(whole, way.nodeIds[1] ?? 0);

      expect((edgeFlags(whole.pedestrianGraph, from, to) ?? 0) & STAIRS_FLAG).toBe(STAIRS_FLAG);
      expect((edgeFlags(whole.pedestrianGraph, to, from) ?? 0) & STAIRS_FLAG).toBe(STAIRS_FLAG);
    }

    // The underpass with its stairs is the short way under the wide road.
    const withStairs = secondsBetween(whole, 'old-bathhouse', 'old-well');
    const without = secondsBetween(whole, 'old-bathhouse', 'old-well', true);
    expect(withStairs).not.toBeNull();
    expect(without).toBeGreaterThan(withStairs ?? Infinity);
    // Where no stairway is on the way, the two times are one.
    expect(secondsBetween(whole, 'bakery', 'town-hall', true)).toBe(
      secondsBetween(whole, 'bakery', 'town-hall'),
    );
  });

  it.each([
    [
      'the private lane were open',
      (way: StreetWay) => way.tags['access'] === 'private',
      'memorial-plaque',
      'tea-room',
    ],
    [
      'the cycleway were a footway',
      (way: StreetWay) => way.tags['highway'] === 'cycleway' && way.tags['foot'] === undefined,
      'arcade-mosaic',
      'covered-market',
    ],
  ])('a walk would be shorter if %s', async (_, says, from, to) => {
    waysThat(drawn, says);
    const opened = await buildTown({
      streets: redrawn((way) => (says(way) ? { ...way, tags: { highway: 'footway' } } : way)),
    });

    expect(secondsBetween(opened, from, to)).toBeLessThan(
      secondsBetween(whole, from, to) ?? -Infinity,
    );
  });
});

describe('the cut of the fixed town', () => {
  /** A limit so short that a Place is joined only to a street it stands on. */
  const onItsOwnStreet = { ...DEFAULT_PEDESTRIAN_NETWORK_SETTINGS, snapLimitMeters: 50 };

  it('keeps the track that leaves the boundary inside the margin, which alone reaches the watchtower', async () => {
    const withMargin = await buildTown({ settings: onItsOwnStreet });
    const atTheBoundary = await buildTown({
      city: { ...town, graphMarginMeters: 0 },
      settings: onItsOwnStreet,
    });

    expect(town.graphMarginMeters).toBeGreaterThan(0);
    expect(withMargin.unreachablePlaceIds).toEqual([]);
    expect(atTheBoundary.unreachablePlaceIds).toEqual(['watchtower']);
    expect(atTheBoundary.pedestrianGraph.nodeCount).toBeLessThan(
      withMargin.pedestrianGraph.nodeCount,
    );
  });

  it('ends the road to the north where the margin ends', () => {
    const [road] = waysThat(
      drawn,
      (way) =>
        footAccess(way.tags) !== null &&
        way.nodeIds.some((id) => graphNodeOf(whole, id) >= 0) &&
        way.nodeIds.some((id) => graphNodeOf(whole, id) < 0),
    );
    const kept = (road?.nodeIds ?? []).map((id) => graphNodeOf(whole, id) >= 0);

    // Kept from its start to one node and from there on left out: cut once, not here and there.
    expect(kept.indexOf(false)).toBeGreaterThan(0);
    expect(kept.slice(kept.indexOf(false))).not.toContain(true);
  });

  it('leaves out streets that are joined to nothing else', () => {
    const islands = waysThat(
      drawn,
      (way) =>
        footAccess(way.tags) !== null && way.nodeIds.every((id) => graphNodeOf(whole, id) < 0),
    );

    expect(islands.length).toBeGreaterThan(0);
  });
});

describe('the network of the fixed town, read by the planner', () => {
  const routing = createRouting({ graph: whole.pedestrianGraph, matrix: whole.sparseMatrix });
  const from = indexOfPlace('town-hall');
  const to = indexOfPlace('viewpoint');

  it('answers a time between two Places on foot, as the matrix stores it', () => {
    const answer = routing.travelTimes.between({
      travelMode: 'foot',
      avoidStairs: false,
      from: { type: 'place', place: from },
      to: { type: 'place', place: to },
    });

    expect(answer).toEqual({
      outcome: 'time',
      seconds: secondsBetween(whole, 'town-hall', 'viewpoint'),
    });
    // No walk is shorter than the straight line: about 660 m, nine minutes at normal pace.
    expect(secondsBetween(whole, 'town-hall', 'viewpoint')).toBeGreaterThan(500);
  });

  it('gives the walk as nodes whose coordinates lead from one Place to the other', () => {
    const walk = routing.paths.path({
      travelMode: 'foot',
      avoidStairs: false,
      from: { type: 'place', place: from },
      to: { type: 'place', place: to },
    });
    if (walk.outcome !== 'path') throw new Error(`No walk: ${walk.outcome}.`);

    const first = walk.nodes[0] ?? -1;
    const last = walk.nodes.at(-1) ?? -1;
    expect(walk.nodes.length).toBeGreaterThan(4);
    expect(whole.coordinates.latitudeE7[first]).toBe(
      degreesE7(places[from]?.location.latitude ?? 0),
    );
    expect(whole.coordinates.longitudeE7[last]).toBe(
      degreesE7(places[to]?.location.longitude ?? 0),
    );
  });

  it.each(['bicycle', 'car'] as const)('has nothing for %s yet', async (travelMode) => {
    const files = new InMemoryObjectStore();
    const builder = new PedestrianNetworkBuilder(files, {
      streetsOf: () => Promise.resolve(drawn),
      identityOf: () => Promise.resolve('the streets drawn by hand'),
    });

    expect(
      await builder.buildNetwork({ city: town, travelMode, places, cutOffSeconds: 600 }),
    ).toEqual({ outcome: 'mode-not-built', travelMode });
    expect(files.writes).toBe(0);
    expect(
      routing.travelTimes.between({
        travelMode,
        avoidStairs: false,
        from: { type: 'place', place: from },
        to: { type: 'place', place: to },
      }),
    ).toEqual({ outcome: 'mode-not-available', travelMode });
  });
});

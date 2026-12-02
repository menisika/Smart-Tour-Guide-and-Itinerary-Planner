/**
 * The network a city is walked on (ADR-0009, points 2, 4 and 10): its
 * pedestrian graph, where the nodes of the graph are, and the sparse matrix
 * of walking times between its Places — built from an extract of the map as
 * a function of its inputs, so that the same inputs give the same bytes.
 *
 * How it is built:
 *
 * 1. **The ways that are walked** are chosen by `walkability.ts`. Every node
 *    of such a way is a node of the graph, so a path over the graph is also
 *    the line of the walk on the map (`RTE-19`).
 * 2. **The cut.** A stretch between two nodes is kept when both lie in the
 *    boundary of the city widened by its margin. Without the margin a part of
 *    a city that is joined to the rest by a road outside the boundary would
 *    reach nothing.
 * 3. **One connected part.** Of what is left, the largest connected part is
 *    kept: a Place put on an island of streets would reach nothing either.
 * 4. **Costs** are whole deciseconds at normal pace, and a stairway is marked.
 * 5. **A Place stands at a node of its own**, at its coordinates, joined to
 *    the nearest node of the streets by the straight walk between them — so
 *    the time to a Place counts the steps from the street to it, and the line
 *    of a walk ends at the Place. A Place with no street within the limit of
 *    the settings is joined to nothing: it reaches no other Place and is
 *    reported, never moved onto a far street in silence.
 * 6. **The matrix** is computed by `routing`, with the search every other
 *    time comes from.
 *
 * Nodes are numbered by the identifiers the map gives them, in ascending
 * order, then the nodes that divide an over-long stretch, then the Places in
 * their order: the order in which an extract lists its streets changes
 * nothing.
 */
import type { Boundary, GeoPoint } from '@promenade/contracts';
import {
  buildGraph,
  computeSparseMatrix,
  type GraphEdge,
  MAX_EDGE_DECISECONDS,
  type PedestrianGraph,
  type SparseMatrix,
} from '@promenade/routing';

import type { NetworkPlace } from '../city-build.api.ts';
import { cutAreaOf, distanceMeters, type Plane } from './geometry.ts';
import { degreesE7, type NodeCoordinates } from './node-coordinates.ts';
import type { StreetExtract, StreetNode } from './street-extract.ts';
import { footAccess } from './walkability.ts';

/** What the build of a pedestrian network can be told. */
export interface PedestrianNetworkSettings {
  /**
   * How fast a person walks at normal pace, in millimetres per second. The
   * specification names the paces and gives them no speed; this is the 4.5
   * km/h the measurements of the first city assumed (research report 06), to
   * be calibrated with `NFR-3`.
   */
  readonly walkingMillimetersPerSecond: number;
  /**
   * How far from the nearest street a Place may stand and still be joined to
   * it. Beyond this the Place reaches nothing and is reported.
   */
  readonly snapLimitMeters: number;
}

export const DEFAULT_PEDESTRIAN_NETWORK_SETTINGS: PedestrianNetworkSettings = {
  walkingMillimetersPerSecond: 1250,
  snapLimitMeters: 250,
};
export const PEDESTRIAN_NETWORK_SETTINGS = Symbol('PedestrianNetworkSettings');

export interface PedestrianNetworkInput {
  readonly streets: StreetExtract;
  /** The boundary of the city. */
  readonly boundary: Boundary;
  /** How far beyond the boundary the graph is cut. */
  readonly marginMeters: number;
  /** The Places, in the order that numbers them in the matrix. */
  readonly places: readonly NetworkPlace[];
  /** Pairs of Places farther apart than this are left out of the matrix. */
  readonly cutOffSeconds: number;
  readonly settings: PedestrianNetworkSettings;
}

export interface PedestrianNetwork {
  readonly graph: PedestrianGraph;
  /** Where node `n` of the graph is. */
  readonly nodes: NodeCoordinates;
  readonly matrix: SparseMatrix;
  /** The Places that reach no other Place within the cut-off, by index, ascending. */
  readonly unreachablePlaces: readonly number[];
  /** What was made of the extract, for the record of a build. */
  readonly summary: {
    /** Nodes of the graph that are nodes of the map. */
    readonly streetNodes: number;
    /** Stretches between two of them, each walked both ways. */
    readonly streetSegments: number;
    /** Stretches of walked ways that reach outside the area the graph is cut to. */
    readonly segmentsOutsideTheArea: number;
    /** Nodes inside the area on streets that are not joined to the largest part. */
    readonly nodesApartFromTheRest: number;
    /** The Places with no street within the limit, by index, ascending. */
    readonly placesOffTheStreets: readonly number[];
  };
}

/**
 * The longest part an over-long stretch is divided into. It is below what an
 * edge can hold, so that a part never rounds past it.
 */
const LONGEST_PART_DECISECONDS = 60_000;

function requireSettings(settings: PedestrianNetworkSettings): void {
  const { walkingMillimetersPerSecond: speed, snapLimitMeters: limit } = settings;
  if (!Number.isInteger(speed) || speed < 1) {
    throw new RangeError(
      `A walking speed is a whole number of millimetres per second, not ${speed}.`,
    );
  }
  if (!Number.isFinite(limit) || limit < 0) {
    throw new RangeError(`A snap limit is a distance in metres, not ${limit}.`);
  }
  if ((limit * 10_000) / speed > LONGEST_PART_DECISECONDS) {
    throw new RangeError(
      `A snap limit of ${limit} m is a longer walk than one edge of the graph can hold.`,
    );
  }
}

/** One stretch of a walked way between two nodes of the map, by their identifiers. */
interface Segment {
  readonly low: number;
  readonly high: number;
  /** A stairway on every way that runs between the two nodes. */
  stairs: boolean;
}

/** Sets of nodes that are joined, by index. */
class JoinedSets {
  private readonly parent: Int32Array;

  constructor(count: number) {
    this.parent = Int32Array.from({ length: count }, (_, index) => index);
  }

  find(node: number): number {
    let root = node;
    while (this.parent[root] !== root) root = this.parent[root] ?? root;
    // Shortens the way for the next question.
    let step = node;
    while (step !== root) {
      const next = this.parent[step] ?? root;
      this.parent[step] = root;
      step = next;
    }
    return root;
  }

  /** The lower root stays, so a set is known by its lowest node. */
  join(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA < rootB) this.parent[rootB] = rootA;
    else this.parent[rootA] = rootB;
  }
}

/** The nodes of the graph near a point, found without looking at every node. */
class NodesNearby {
  private readonly cells = new Map<string, number[]>();
  private readonly cellMeters: number;
  private readonly x: (point: GeoPoint) => number;
  private readonly y: (point: GeoPoint) => number;

  constructor(plane: Plane, reachMeters: number) {
    // A little wider than the reach: the plane and the arc differ by a hair.
    this.cellMeters = reachMeters * 1.01 + 1;
    this.x = (point) => Math.floor(plane.x(point.longitude) / this.cellMeters);
    this.y = (point) => Math.floor(plane.y(point.latitude) / this.cellMeters);
  }

  add(node: number, point: GeoPoint): void {
    const key = `${this.x(point)}/${this.y(point)}`;
    const cell = this.cells.get(key);
    if (cell === undefined) this.cells.set(key, [node]);
    else cell.push(node);
  }

  /** Every node within the reach of the point, and some a little beyond. */
  around(point: GeoPoint): number[] {
    const x = this.x(point);
    const y = this.y(point);
    const found: number[] = [];
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        found.push(...(this.cells.get(`${x + dx}/${y + dy}`) ?? []));
      }
    }
    return found;
  }
}

/**
 * Builds the network of a city. See the head of this file for the rules.
 *
 * Throws a `RangeError` for settings that are no settings, for a node that
 * the extract holds twice, and for a cut-off the matrix cannot hold.
 */
export function buildPedestrianNetwork(input: PedestrianNetworkInput): PedestrianNetwork {
  const { streets, places, settings } = input;
  requireSettings(settings);
  const area = cutAreaOf(input.boundary, input.marginMeters);
  const deciseconds = (meters: number): number =>
    Math.round((meters * 10_000) / settings.walkingMillimetersPerSecond);

  const mapNodes = new Map<number, StreetNode>();
  for (const node of streets.nodes) {
    if (mapNodes.has(node.id)) {
      throw new RangeError(`The extract holds node ${node.id} twice.`);
    }
    mapNodes.set(node.id, node);
  }

  // ── The stretches of walked ways inside the area ──────────────────────────
  const inArea = new Map<number, boolean>();
  const isInArea = (node: StreetNode): boolean => {
    let known = inArea.get(node.id);
    if (known === undefined) {
      known = area.holds(node);
      inArea.set(node.id, known);
    }
    return known;
  };

  const segments = new Map<string, Segment>();
  let segmentsOutsideTheArea = 0;
  for (const way of streets.ways) {
    const access = footAccess(way.tags);
    if (access === null) continue;

    for (let index = 1; index < way.nodeIds.length; index += 1) {
      // An extract cut at its edge names nodes it does not hold: no stretch there.
      const from = mapNodes.get(way.nodeIds[index - 1] ?? 0);
      const to = mapNodes.get(way.nodeIds[index] ?? 0);
      if (from === undefined || to === undefined || from.id === to.id) continue;
      if (!isInArea(from) || !isInArea(to)) {
        segmentsOutsideTheArea += 1;
        continue;
      }

      const low = Math.min(from.id, to.id);
      const high = Math.max(from.id, to.id);
      const key = `${low}/${high}`;
      const known = segments.get(key);
      // Two ways over the same two nodes — a footway drawn over a stairway:
      // the walk that needs no stairs is there, so the stretch is no stairway.
      if (known === undefined) segments.set(key, { low, high, stairs: access.stairs });
      else known.stairs &&= access.stairs;
    }
  }

  // ── The largest connected part ────────────────────────────────────────────
  const ids = [...new Set([...segments.values()].flatMap(({ low, high }) => [low, high]))].sort(
    (a, b) => a - b,
  );
  const indexOfId = new Map(ids.map((id, index) => [id, index]));
  const joined = new JoinedSets(ids.length);
  for (const { low, high } of segments.values()) {
    joined.join(indexOfId.get(low) ?? 0, indexOfId.get(high) ?? 0);
  }
  const sizeOfPart = new Map<number, number>();
  for (let index = 0; index < ids.length; index += 1) {
    const part = joined.find(index);
    sizeOfPart.set(part, (sizeOfPart.get(part) ?? 0) + 1);
  }
  // Of two parts of one size, the one with the lowest node: a part is known by it.
  let largest = -1;
  for (const [part, size] of sizeOfPart) {
    const best = sizeOfPart.get(largest) ?? 0;
    if (size > best || (size === best && part < largest)) largest = part;
  }

  // ── The nodes and edges of the streets ────────────────────────────────────
  const points: GeoPoint[] = [];
  const nodeOfId = new Map<number, number>();
  for (let index = 0; index < ids.length; index += 1) {
    const node = mapNodes.get(ids[index] ?? 0);
    if (node === undefined || joined.find(index) !== largest) continue;
    nodeOfId.set(node.id, points.length);
    points.push({ latitude: node.latitude, longitude: node.longitude });
  }
  const streetNodes = points.length;

  const kept = [...segments.values()]
    .filter(({ low }) => nodeOfId.has(low))
    .sort((a, b) => a.low - b.low || a.high - b.high);
  const edges: GraphEdge[] = [];
  const walkBothWays = (from: number, to: number, cost: number, stairs: boolean): void => {
    edges.push({ from, to, deciseconds: cost, stairs });
    edges.push({ from: to, to: from, deciseconds: cost, stairs });
  };

  for (const { low, high, stairs } of kept) {
    const from = nodeOfId.get(low) ?? 0;
    const to = nodeOfId.get(high) ?? 0;
    const start = points[from] ?? { latitude: 0, longitude: 0 };
    const end = points[to] ?? { latitude: 0, longitude: 0 };
    const cost = deciseconds(distanceMeters(start, end));
    if (cost <= MAX_EDGE_DECISECONDS) {
      walkBothWays(from, to, cost, stairs);
      continue;
    }

    // A stretch too long for one edge is walked in equal parts: cutting its
    // cost down to what an edge holds would promise a shorter walk than it is.
    const parts = Math.ceil(cost / LONGEST_PART_DECISECONDS);
    let previous = from;
    let previousPoint = start;
    for (let part = 1; part <= parts; part += 1) {
      const point =
        part === parts
          ? end
          : {
              latitude: start.latitude + ((end.latitude - start.latitude) * part) / parts,
              longitude: start.longitude + ((end.longitude - start.longitude) * part) / parts,
            };
      const node = part === parts ? to : points.push(point) - 1;
      walkBothWays(previous, node, deciseconds(distanceMeters(previousPoint, point)), stairs);
      previous = node;
      previousPoint = point;
    }
  }

  // ── The Places ────────────────────────────────────────────────────────────
  const nearby = new NodesNearby(area.plane, settings.snapLimitMeters);
  points.forEach((point, node) => {
    nearby.add(node, point);
  });

  const placeNode: number[] = [];
  const placesOffTheStreets: number[] = [];
  places.forEach((place, index) => {
    let nearest = -1;
    let nearestMeters = Infinity;
    for (const node of nearby.around(place.location)) {
      const meters = distanceMeters(place.location, points[node] ?? place.location);
      if (meters < nearestMeters || (meters === nearestMeters && node < nearest)) {
        nearest = node;
        nearestMeters = meters;
      }
    }

    const own = points.push(place.location) - 1;
    placeNode.push(own);
    if (nearest >= 0 && nearestMeters <= settings.snapLimitMeters) {
      walkBothWays(own, nearest, deciseconds(nearestMeters), false);
    } else {
      placesOffTheStreets.push(index);
    }
  });

  // ── The three things a network is ─────────────────────────────────────────
  const graph = buildGraph({ travelMode: 'foot', nodeCount: points.length, edges });
  const matrix = computeSparseMatrix(graph, placeNode, input.cutOffSeconds);
  const unreachablePlaces: number[] = [];
  for (let place = 0; place < places.length; place += 1) {
    if (matrix.firstPair[place] === matrix.firstPair[place + 1]) unreachablePlaces.push(place);
  }

  return {
    graph,
    nodes: {
      nodeCount: points.length,
      latitudeE7: Int32Array.from(points, (point) => degreesE7(point.latitude)),
      longitudeE7: Int32Array.from(points, (point) => degreesE7(point.longitude)),
    },
    matrix,
    unreachablePlaces,
    summary: {
      streetNodes,
      streetSegments: kept.length,
      segmentsOutsideTheArea,
      nodesApartFromTheRest: ids.length - streetNodes,
      placesOffTheStreets,
    },
  };
}

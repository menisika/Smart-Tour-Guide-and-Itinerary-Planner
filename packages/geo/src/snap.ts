/**
 * Snapping a point to a node of a city's graph (ADR-0009, points 4 and 8):
 * the centre of the cell a person's position was coarsened to, a point picked
 * on the map, a Custom Place. `routing` takes nodes and never a coordinate,
 * so whoever holds the coordinates of the nodes turns the point into a node
 * first — the API today, the application from S4.
 */
import type { GeoPoint } from '@promenade/contracts';

import { distanceMeters } from './distance.ts';
import { type NodeCoordinates, pointOfNode } from './node-coordinates.ts';

/**
 * What snapping reads of a graph: which nodes have an edge. It is the shape
 * of the graph of `routing`, stated structurally so that this package does
 * not depend on it. The edges of node `n` are those at `firstOut[n]` up to,
 * not including, `firstOut[n + 1]`.
 */
export interface NodesWithEdges {
  readonly nodeCount: number;
  readonly firstOut: ArrayLike<number>;
}

/** The node a point was snapped to, and how far from the point it stands. */
export interface SnappedPoint {
  readonly node: number;
  /** The straight distance from the point to the node, in metres. */
  readonly distanceMeters: number;
}

const UNITS_PER_DEGREE = 10_000_000;
const RADIANS_PER_DEGREE = Math.PI / 180;

/**
 * The node of the graph nearest to the point, or `null` when none stands
 * within `limitMeters` of it — the point is then not on the streets of this
 * city at all.
 *
 * A node with no edge is skipped: it is a Place off the streets, joined to
 * nothing, and a walk snapped to it would reach nowhere. Of two nodes at the
 * same distance the one with the lower index is taken, so the same point
 * always gives the same node.
 *
 * Every node is looked at once. Which is nearest is decided on a flat sheet
 * laid on the ground at the latitude of the point — exact enough across a
 * city to order nodes — and the distance answered is measured along the
 * surface.
 */
export function snapToNode(
  graph: NodesWithEdges,
  coordinates: NodeCoordinates,
  point: GeoPoint,
  limitMeters: number,
): SnappedPoint | null {
  if (coordinates.nodeCount !== graph.nodeCount) {
    throw new RangeError(
      `The coordinates place ${coordinates.nodeCount} nodes, and the graph has ${graph.nodeCount}.`,
    );
  }

  const latitudeE7 = point.latitude * UNITS_PER_DEGREE;
  const longitudeE7 = point.longitude * UNITS_PER_DEGREE;
  // A degree of longitude is shorter than one of latitude by this factor.
  const shrink = Math.cos(point.latitude * RADIANS_PER_DEGREE);

  let nearest = -1;
  let nearestSquare = Infinity;
  for (let node = 0; node < graph.nodeCount; node += 1) {
    if ((graph.firstOut[node + 1] ?? 0) <= (graph.firstOut[node] ?? 0)) continue;

    const north = (coordinates.latitudeE7[node] ?? 0) - latitudeE7;
    let east = (coordinates.longitudeE7[node] ?? 0) - longitudeE7;
    // The shorter way round the globe, for a city that lies on the 180th meridian.
    if (east > 180 * UNITS_PER_DEGREE) east -= 360 * UNITS_PER_DEGREE;
    else if (east < -180 * UNITS_PER_DEGREE) east += 360 * UNITS_PER_DEGREE;
    east *= shrink;

    const square = north * north + east * east;
    if (square < nearestSquare) {
      nearest = node;
      nearestSquare = square;
    }
  }
  if (nearest === -1) return null;

  const distance = distanceMeters(point, pointOfNode(coordinates, nearest));
  return distance <= limitMeters ? { node: nearest, distanceMeters: distance } : null;
}

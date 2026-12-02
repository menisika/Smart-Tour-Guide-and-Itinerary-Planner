/**
 * The walking line of a leg (`RTE-19`): the nodes of a path over a city's
 * graph, as `routing` answers them, turned into the positions a map draws.
 *
 * It is done here and not in `routing`, which holds no coordinate.
 */
import type { WalkingLine } from '@promenade/contracts';

import type { NodeCoordinates } from './node-coordinates.ts';

const UNITS_PER_DEGREE = 10_000_000;

/** A position as GeoJSON and the wire answer write it: longitude first. */
type Position = [longitude: number, latitude: number];

function positionOfNode(coordinates: NodeCoordinates, node: number): Position {
  const latitude = coordinates.latitudeE7[node];
  const longitude = coordinates.longitudeE7[node];
  if (latitude === undefined || longitude === undefined) {
    throw new RangeError(`${node} is no node of the ${coordinates.nodeCount} with coordinates.`);
  }
  return [longitude / UNITS_PER_DEGREE, latitude / UNITS_PER_DEGREE];
}

/**
 * The line of a path: one position per node, in the order the nodes are
 * walked, each `[longitude, latitude]` in degrees.
 *
 * A coordinate is the whole number of the nodes' file divided by ten million
 * and nothing else, so the same path gives the same numbers on every run and
 * on every engine. A path of one node — a leg that goes nowhere — is its one
 * position twice, since a line has two ends.
 */
export function walkingLineOf(coordinates: NodeCoordinates, nodes: readonly number[]): WalkingLine {
  const [only] = nodes;
  if (only === undefined) throw new RangeError('A path has at least one node.');
  if (nodes.length === 1) {
    return [positionOfNode(coordinates, only), positionOfNode(coordinates, only)];
  }
  return nodes.map((node) => positionOfNode(coordinates, node));
}

/**
 * The area the map of a city is cut to: the box around its boundary, widened
 * by the margin stored on the city — the same margin the pedestrian graph is
 * cut with (ADR-0009, point 10), so that a walk that leaves the boundary has
 * a map behind it.
 *
 * A box and not the boundary itself: tiles are squares, a screen is a
 * rectangle, and what lies between two parts of a city belongs on its map.
 */
import type { Boundary } from '@promenade/contracts';

/** A box on the map, in degrees. */
export interface MapArea {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** The mean radius of the Earth. */
const EARTH_RADIUS_METERS = 6_371_008.8;
const RADIANS_PER_DEGREE = Math.PI / 180;
const METERS_PER_DEGREE = EARTH_RADIUS_METERS * RADIANS_PER_DEGREE;

/** Where the square map of the world ends: the projection of the tiles reaches no farther. */
const MAP_EDGE_LATITUDE = 85.0511287;

/** A degree is written with seven decimal places: about a centimetre. */
const STEPS_PER_DEGREE = 10_000_000;

const outwardDown = (degrees: number): number =>
  Math.floor(degrees * STEPS_PER_DEGREE) / STEPS_PER_DEGREE;
const outwardUp = (degrees: number): number =>
  Math.ceil(degrees * STEPS_PER_DEGREE) / STEPS_PER_DEGREE;

/**
 * The box around a boundary, widened on every side by at least the margin
 * and rounded outward to seven decimal places, so that the same city gives
 * the same box wherever it is computed.
 *
 * A boundary that lies across the 180th meridian gives a box round the
 * world: no city of the base does, and the cut would be right, only wide.
 */
export function mapAreaOf(boundary: Boundary, marginMeters: number): MapArea {
  if (!Number.isFinite(marginMeters) || marginMeters < 0) {
    throw new RangeError(`A margin is a distance in metres, not ${marginMeters}.`);
  }

  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of boundary.coordinates) {
    for (const ring of polygon) {
      for (const [longitude, latitude] of ring) {
        west = Math.min(west, longitude);
        east = Math.max(east, longitude);
        south = Math.min(south, latitude);
        north = Math.max(north, latitude);
      }
    }
  }

  const marginOfLatitude = marginMeters / METERS_PER_DEGREE;
  south = Math.max(-MAP_EDGE_LATITUDE, south - marginOfLatitude);
  north = Math.min(MAP_EDGE_LATITUDE, north + marginOfLatitude);

  // A degree of longitude is shortest at the edge farthest from the equator:
  // measured there, the margin is kept along the whole side.
  const farthestLatitude = Math.max(Math.abs(south), Math.abs(north));
  const marginOfLongitude =
    marginMeters / (METERS_PER_DEGREE * Math.cos(farthestLatitude * RADIANS_PER_DEGREE));

  return {
    west: outwardDown(Math.max(-180, west - marginOfLongitude)),
    south: outwardDown(south),
    east: outwardUp(Math.min(180, east + marginOfLongitude)),
    north: outwardUp(north),
  };
}

/** The box as `pmtiles extract --bbox` reads it: west, south, east, north. */
export function bboxArgument(area: MapArea): string {
  return [area.west, area.south, area.east, area.north]
    .map((degrees) => degrees.toFixed(7))
    .join(',');
}

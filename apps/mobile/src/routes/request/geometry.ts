import type { Boundary, CityListing } from '@promenade/contracts';

import type { MapBounds, MapPosition } from '../../map';

/**
 * The little geometry the request screen needs on the device: how long a
 * walking line is, what a boundary spans, which city a point is in. Ordinary
 * floating-point arithmetic over coordinates, which is why none of it is in a
 * planning package (ADR-0006, point 2).
 */

/** The mean radius of the Earth, in metres. */
const EARTH_RADIUS_METERS = 6_371_008.8;
const RADIANS_PER_DEGREE = Math.PI / 180;

/** The distance between two positions along the surface, in metres (haversine). */
export function distanceMeters(a: MapPosition, b: MapPosition): number {
  const halfLatitude = ((b[1] - a[1]) * RADIANS_PER_DEGREE) / 2;
  const halfLongitude = ((b[0] - a[0]) * RADIANS_PER_DEGREE) / 2;
  const h =
    Math.sin(halfLatitude) ** 2 +
    Math.cos(a[1] * RADIANS_PER_DEGREE) *
      Math.cos(b[1] * RADIANS_PER_DEGREE) *
      Math.sin(halfLongitude) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** The length of a line, in metres. */
export function lineLengthMeters(line: readonly MapPosition[]): number {
  let length = 0;
  for (let index = 1; index < line.length; index += 1) {
    const from = line[index - 1];
    const to = line[index];
    if (from !== undefined && to !== undefined) length += distanceMeters(from, to);
  }
  return length;
}

/** The smallest bounds that hold every position, or `null` for none. */
export function boundsOfPositions(positions: Iterable<MapPosition>): MapBounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [longitude, latitude] of positions) {
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  }
  return west === Infinity ? null : [west, south, east, north];
}

function* positionsOf(boundary: Boundary): Generator<MapPosition> {
  for (const polygon of boundary.coordinates) {
    for (const ring of polygon) yield* ring;
  }
}

/** What a boundary spans: what the map shows for a city or one of its areas. */
export function boundsOfBoundary(boundary: Boundary): MapBounds | null {
  return boundsOfPositions(positionsOf(boundary));
}

/** Bounds a little wider than the positions, so that a mark at the edge is not cut. */
export function withMargin(bounds: MapBounds, share: number): MapBounds {
  const [west, south, east, north] = bounds;
  // A single position has no span of its own: it gets a few hundred metres.
  const least = 0.002;
  const wide = Math.max(east - west, least) * share;
  const high = Math.max(north - south, least) * share;
  return [
    Math.max(-180, west - wide),
    Math.max(-90, south - high),
    Math.min(180, east + wide),
    Math.min(90, north + high),
  ];
}

/** Whether a ring holds a position (even–odd rule). */
function ringHolds(ring: readonly MapPosition[], [x, y]: MapPosition): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a === undefined || b === undefined) continue;
    const crosses = a[1] > y !== b[1] > y;
    if (crosses && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Whether a position is inside a boundary: in the outer ring of a polygon and in none of its holes. */
export function boundaryHolds(boundary: Boundary, position: MapPosition): boolean {
  return boundary.coordinates.some(
    ([outer, ...holes]) =>
      outer !== undefined &&
      ringHolds(outer, position) &&
      !holes.some((hole) => ringHolds(hole, position)),
  );
}

/** A city a Route can be asked for in: one with a published version. */
export function isPublished(city: CityListing): boolean {
  return city.versionId !== null;
}

/** The published city a position is in, or `null` outside every one of them. */
export function cityAt(cities: readonly CityListing[], position: MapPosition): CityListing | null {
  return cities.find((city) => isPublished(city) && boundaryHolds(city.boundary, position)) ?? null;
}

/** How far a position lies from the nearest corner of a boundary, in metres: near enough to rank. */
function metersToBoundary(boundary: Boundary, position: MapPosition): number {
  let least = Infinity;
  for (const corner of positionsOf(boundary))
    least = Math.min(least, distanceMeters(position, corner));
  return least;
}

/**
 * The published city a position is in, or else the one nearest to it; `null`
 * where no city is published. A point just past the boundary of a city may
 * still be near its streets, and only the server, which knows them, can say.
 */
export function cityNearest(
  cities: readonly CityListing[],
  position: MapPosition,
): CityListing | null {
  const inside = cityAt(cities, position);
  if (inside !== null) return inside;
  let nearest: CityListing | null = null;
  let least = Infinity;
  for (const city of cities) {
    if (!isPublished(city)) continue;
    const meters = metersToBoundary(city.boundary, position);
    if (meters < least) {
      least = meters;
      nearest = city;
    }
  }
  return nearest;
}

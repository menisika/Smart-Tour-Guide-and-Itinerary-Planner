/**
 * The geometry the build of a network needs: how far apart two points are,
 * and whether a point lies in the area a city's graph is cut to.
 *
 * This is where coordinates are turned into whole numbers. It is ordinary
 * floating-point arithmetic, and it runs once, when city data is built: what
 * leaves the build — costs, node indices — is integers, and `routing` never
 * sees a coordinate (ADR-0006, point 2).
 */
import type { Boundary, GeoPoint } from '@promenade/contracts';

/** The mean radius of the Earth. */
const EARTH_RADIUS_METERS = 6_371_008.8;
const RADIANS_PER_DEGREE = Math.PI / 180;
const METERS_PER_DEGREE = EARTH_RADIUS_METERS * RADIANS_PER_DEGREE;

/** The distance between two points along the surface, in metres (haversine). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const halfLatitude = ((b.latitude - a.latitude) * RADIANS_PER_DEGREE) / 2;
  const halfLongitude = ((b.longitude - a.longitude) * RADIANS_PER_DEGREE) / 2;
  const h =
    Math.sin(halfLatitude) ** 2 +
    Math.cos(a.latitude * RADIANS_PER_DEGREE) *
      Math.cos(b.latitude * RADIANS_PER_DEGREE) *
      Math.sin(halfLongitude) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, h)));
}

/**
 * A flat sheet laid on the ground around one latitude, in metres. Across a
 * city it is off by a few parts in a million, which is enough to tell which
 * node is nearest and whether a point is within a margin; the length of a
 * street is measured with {@link distanceMeters} instead.
 */
export interface Plane {
  x(longitude: number): number;
  y(latitude: number): number;
}

export function planeAt(latitude: number): Plane {
  const metersPerDegreeOfLongitude = METERS_PER_DEGREE * Math.cos(latitude * RADIANS_PER_DEGREE);

  return {
    x: (longitude) => longitude * metersPerDegreeOfLongitude,
    y: (lat) => lat * METERS_PER_DEGREE,
  };
}

/** The latitude half-way between the southernmost and the northernmost point of a boundary. */
export function middleLatitude(boundary: Boundary): number {
  let south = Infinity;
  let north = -Infinity;
  for (const polygon of boundary.coordinates) {
    for (const ring of polygon) {
      for (const [, latitude] of ring) {
        south = Math.min(south, latitude);
        north = Math.max(north, latitude);
      }
    }
  }
  return (south + north) / 2;
}

/** A ring of a boundary on the plane: `x[i]`, `y[i]`, closed. */
interface FlatRing {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

/** Whether a point is inside a ring, by counting the crossings of a ray to the east. */
function ringHolds(ring: FlatRing, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.x.length - 1; i < ring.x.length; j = i, i += 1) {
    const yi = ring.y[i] ?? 0;
    const yj = ring.y[j] ?? 0;
    if (yi > y === yj > y) continue;

    const xi = ring.x[i] ?? 0;
    const xj = ring.x[j] ?? 0;
    if (x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  return inside;
}

/** The square of the distance from a point to the nearest point of a ring. */
function squaredDistanceToRing(ring: FlatRing, x: number, y: number): number {
  let nearest = Infinity;
  for (let i = 1; i < ring.x.length; i += 1) {
    const ax = ring.x[i - 1] ?? 0;
    const ay = ring.y[i - 1] ?? 0;
    const dx = (ring.x[i] ?? 0) - ax;
    const dy = (ring.y[i] ?? 0) - ay;
    const lengthSquared = dx * dx + dy * dy;
    // How far along the side the nearest point lies, from 0 at one end to 1 at the other.
    const along =
      lengthSquared === 0
        ? 0
        : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / lengthSquared));
    const offX = x - (ax + along * dx);
    const offY = y - (ay + along * dy);
    nearest = Math.min(nearest, offX * offX + offY * offY);
  }
  return nearest;
}

/** The area the graph of a city is cut to. */
export interface CutArea {
  /** The plane the area was measured on, for whoever measures beside it. */
  readonly plane: Plane;
  holds(point: GeoPoint): boolean;
}

/**
 * The boundary of a city widened by its margin (ADR-0009, point 10): a point
 * is in the area when it lies inside the boundary, or outside it and no
 * farther from it than the margin. A hole of the boundary is outside.
 */
export function cutAreaOf(boundary: Boundary, marginMeters: number): CutArea {
  if (!Number.isFinite(marginMeters) || marginMeters < 0) {
    throw new RangeError(`A margin is a distance in metres, not ${marginMeters}.`);
  }

  const plane = planeAt(middleLatitude(boundary));
  const polygons: FlatRing[][] = boundary.coordinates.map((polygon) =>
    polygon.map((ring) => ({
      x: Float64Array.from(ring, ([longitude]) => plane.x(longitude)),
      y: Float64Array.from(ring, ([, latitude]) => plane.y(latitude)),
    })),
  );

  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  const rings = polygons.flat();
  for (const ring of rings) {
    for (let i = 0; i < ring.x.length; i += 1) {
      west = Math.min(west, ring.x[i] ?? 0);
      east = Math.max(east, ring.x[i] ?? 0);
      south = Math.min(south, ring.y[i] ?? 0);
      north = Math.max(north, ring.y[i] ?? 0);
    }
  }
  const marginSquared = marginMeters * marginMeters;

  return {
    plane,
    holds(point) {
      const x = plane.x(point.longitude);
      const y = plane.y(point.latitude);
      if (
        x < west - marginMeters ||
        x > east + marginMeters ||
        y < south - marginMeters ||
        y > north + marginMeters
      ) {
        return false;
      }

      for (const [outer, ...holes] of polygons) {
        if (outer === undefined || !ringHolds(outer, x, y)) continue;
        if (!holes.some((hole) => ringHolds(hole, x, y))) return true;
      }
      return rings.some((ring) => squaredDistanceToRing(ring, x, y) <= marginSquared);
    },
  };
}

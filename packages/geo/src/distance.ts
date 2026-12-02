/**
 * How far apart two points are on the ground.
 *
 * Ordinary floating-point arithmetic over coordinates: this is why the
 * function lives here and not in `routing`, which never sees a coordinate
 * (ADR-0006, point 2).
 */
import type { GeoPoint } from '@promenade/contracts';

/** The mean radius of the Earth. */
const EARTH_RADIUS_METERS = 6_371_008.8;
const RADIANS_PER_DEGREE = Math.PI / 180;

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

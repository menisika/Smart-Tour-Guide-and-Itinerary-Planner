import type { CityVersionPlace, GeoPoint, NearbyPlace } from '@promenade/contracts';

/** The mean radius of the Earth, in metres. */
const EARTH_RADIUS_METERS = 6_371_008.8;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * The straight distance between two points over the ground, in metres: the
 * arc of a great circle, by the haversine formula. Good to a few parts in a
 * thousand anywhere, which is finer than "near" needs.
 *
 * It is a number for a list and a map, not a walking time: those come from
 * the network of the city, in `packages/routing`.
 */
export function straightDistanceMeters(from: GeoPoint, to: GeoPoint): number {
  const latitude = radians(to.latitude - from.latitude);
  const longitude = radians(to.longitude - from.longitude);
  const chord =
    Math.sin(latitude / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitude / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(chord)));
}

/** Identifiers in the order the base issued them — by their number — and any other text after its length. */
function byIdentifier(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * The Places of a version within a circle, nearest first, with what a map
 * and a list show of each. The distance is in whole metres, and whole metres
 * are what the circle and the order are decided by, so that the answer agrees
 * with the numbers it shows: no Place is listed farther than the radius, and
 * two Places at the same number of metres are in the order of their
 * identifiers.
 *
 * A Venue that no Curator selected is not listed: the version carries it only
 * as the place of a Break (S1.1-10), and Venues become Places only by a
 * Curator's selection (`PLC-6`).
 */
export function placesNear(
  places: readonly CityVersionPlace[],
  point: GeoPoint,
  radiusMeters: number,
  limit: number,
): NearbyPlace[] {
  return places
    .filter((place) => !place.breakOnly)
    .map((place) => ({
      place,
      distanceMeters: Math.round(straightDistanceMeters(point, place.location)),
    }))
    .filter(({ distanceMeters }) => distanceMeters <= radiusMeters)
    .sort(
      (a, b) =>
        a.distanceMeters - b.distanceMeters || byIdentifier(a.place.placeId, b.place.placeId),
    )
    .slice(0, limit)
    .map(({ place, distanceMeters }) => ({
      placeId: place.placeId,
      kindId: place.kindId,
      role: place.role,
      experience: place.experience,
      status: place.status,
      location: place.location,
      names: place.names.map(({ locale, name }) => ({ locale, name })),
      distanceMeters,
    }));
}

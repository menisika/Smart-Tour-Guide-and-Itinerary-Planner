/**
 * The test Route: which city it is planned in, where it begins, what is
 * asked for, and how its stops are named. Nothing here names a city: the
 * city is the one published, or the one the owner names.
 */
import type { Boundary, CityListing, RoutePlace, RouteRequest } from '@promenade/contracts';
import type { HandoverWords } from '@promenade/geo';

import type { Probe } from './search.ts';
import { UsageError } from './settings.ts';

/** The city to plan in: the one named, else the only one published. */
export function cityToPlan(cities: readonly CityListing[], cityId: string | null): CityListing {
  const published = cities.map((city) => city.cityId).join(', ');
  if (cityId !== null) {
    const named = cities.find((city) => city.cityId === cityId);
    if (named === undefined) {
      throw new UsageError(
        `No city "${cityId}" is published here. Published: ${published || 'none'}.`,
      );
    }
    return named;
  }
  const [only, ...more] = cities;
  if (only === undefined) {
    throw new UsageError(
      'No city is published here: publish one first (docs/development.md, "The base of Places").',
    );
  }
  if (more.length > 0) {
    throw new UsageError(`More than one city is published (${published}): name one with --city.`);
  }
  return only;
}

/** The middle of the box around a city's area: where the Route begins unless told otherwise. */
export function middleOf(boundary: Boundary): { latitude: number; longitude: number } {
  const positions = boundary.coordinates.flat(2);
  const longitudes = positions.map((position) => position[0]);
  const latitudes = positions.map((position) => position[1]);
  return {
    latitude: (Math.min(...latitudes) + Math.max(...latitudes)) / 2,
    longitude: (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
  };
}

/** The size of the cell the Route begins and ends in, as a phone coarsens its position (100–150 m). */
const CELL_METERS = 100;

/**
 * The request of the test Route: on foot, a Party of one at a brisk pace
 * with a neutral Profile, every Place seen from outside — so that many stops
 * fit — beginning and ending in the cell of `from`, as a Route started from
 * the person's position. Its stops are then all Places: a start or a finish
 * taken from the position is never handed over (ADR-0032, point 2).
 */
export function checkRequest(
  cityId: string,
  from: { readonly latitude: number; readonly longitude: number },
  startAt: number,
  probe: Probe,
): RouteRequest {
  const cell = {
    kind: 'cell',
    centerLatitude: from.latitude,
    centerLongitude: from.longitude,
    sizeMeters: CELL_METERS,
  } as const;
  return {
    cityId,
    travelMode: 'foot',
    members: [{ memberId: 'check', interests: [], dealbreakers: [], pace: 'brisk' }],
    start: cell,
    finish: cell,
    when: { kind: 'at', startAt },
    durationSeconds: probe.durationSeconds,
    goInside: false,
    unusualPercent: 50,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: 'auto',
    optionNumber: probe.optionNumber,
  };
}

/**
 * How the stops are named: in `locale`, else in its language, else by the
 * first name the Place has — its local one (`I18N-2`), as the application
 * names them (`nameOf` of `apps/mobile/src/routes/request/offered.ts`).
 */
export function wordsOf(locale: string): HandoverWords {
  const wanted = locale.toLowerCase();
  const language = wanted.split('-')[0];
  return {
    start: 'Start',
    finish: 'Finish',
    place: (place: RoutePlace) =>
      (
        place.names.find((item) => item.locale.toLowerCase() === wanted) ??
        place.names.find((item) => item.locale.toLowerCase().split('-')[0] === language) ??
        place.names[0]
      )?.name ?? place.placeId,
  };
}

import type { AccessRules, Place } from '@promenade/contracts';

import type { CombinedAccessRules, ResolvedHours } from '../../../places.api.ts';
import type { PlaceOfBase } from '../version-places.ts';

/**
 * Places for the tests of the city version, as the build reads them from the
 * base. Everything is invented: the identifiers are numbers of no base, the
 * names are in a language of no country, and the points lie in open sea.
 */

/** A plain sight that is open, visible and named, standing in no Territory. */
export function placeOfBase(
  placeId: string,
  changes: Partial<Place> = {},
  read: Partial<Omit<PlaceOfBase, 'place'>> = {},
): PlaceOfBase {
  const place: Place = {
    placeId,
    regionId: 'province-a1',
    cityId: 'city-a',
    kindId: 'sight',
    experience: 'outside',
    status: 'open',
    typicalVisitSeconds: 600,
    parentTerritoryId: null,
    manual: false,
    triggerRadiusMeters: null,
    hidden: false,
    curatorSelected: false,
    themeScores: [],
    tags: {},
    location: { latitude: 0.15, longitude: 0.15 },
    boundary: null,
    names: [{ locale: 'eo', name: `Loko ${placeId}`, origin: 'source', local: true }],
    accessRules: null,
    parking: [],
    ...changes,
  };

  return {
    place,
    hours: unknownHours(placeId),
    access: accessOf(placeId, [place.accessRules]),
    popularity: 0,
    unknownPopularity: false,
    lastCheckedOn: null,
    ...read,
  };
}

/** Hours of which nothing is known: no confidence and nothing that bounds a visit. */
export function unknownHours(placeId: string): ResolvedHours {
  return { placeId, confidence: 'unknown', intervals: null, warnsOfUnknownHours: false };
}

/** Access Rules that state a price, in the currency code kept for tests. */
export function rulesWith(changes: Partial<AccessRules> = {}): AccessRules {
  return {
    openingHours: null,
    hoursConfidence: 'unknown',
    price: null,
    ticketRequired: null,
    ...changes,
  };
}

/**
 * The levels that bind a Place — its own rules first, then those of each
 * Territory above it — as `TerritoriesApi.combinedAccessRules` hands them
 * over. Only the levels are filled: the build reads nothing else of it.
 */
export function accessOf(
  placeId: string,
  levels: readonly (AccessRules | null)[],
): CombinedAccessRules {
  return {
    placeId,
    levels: levels.map((rules, depth) => ({
      placeId: depth === 0 ? placeId : `${placeId}00${String(depth)}`,
      rules,
    })),
    prices: [],
    pricesComplete: false,
    ticketRequired: null,
  };
}

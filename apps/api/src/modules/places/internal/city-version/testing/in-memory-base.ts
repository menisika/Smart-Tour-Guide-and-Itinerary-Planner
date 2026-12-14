import {
  type Area,
  type City,
  type CityVersionManifest,
  type LocalizedName,
  type Place,
  placeKinds,
} from '@promenade/contracts';

import type { Transaction } from '../../../../../platform/database/index.ts';
import type {
  CombinedAccessRules,
  HoursApi,
  ResolvedHours,
  TerritoriesApi,
} from '../../../places.api.ts';
import { dayNumberOf, SECONDS_PER_DAY } from '../../hours/civil-day.ts';
import type { CityBuildBase, CityBuildRegister } from '../city-build.ts';
import type { CityVersionRegister } from '../city-version-register.ts';
import type { PublishedRegister } from '../published-cities.ts';

/**
 * A base of Places that lives in memory, for the tests of the build that must
 * run with nothing started. It answers what the build asks of the base, of
 * the tree of Territories and of the hours, from Places a test put into it —
 * in a plain way: no boundary is read and no rule of opening hours parsed.
 * What a real base makes of a real seed is checked by
 * `city-version.suite.ts`, against Postgres.
 */
export interface InMemoryBase {
  readonly base: CityBuildBase;
  readonly territories: TerritoriesApi;
  readonly hours: HoursApi;
  readonly unitOfWork: { run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> };
  readonly register: CityBuildRegister &
    PublishedRegister &
    Pick<CityVersionRegister, 'knowsCity' | 'listCities'> &
    InMemoryRegister;
  /** What was asked of the doubles, in order: `assignParents city-a`, `resolveHoursOfCity city-a`. */
  readonly log: string[];
  /** Puts the city, with its names in the languages it has. */
  putCity(city: City, names?: readonly LocalizedName[]): void;
  putArea(area: Area, names?: readonly LocalizedName[]): void;
  putPlace(place: Place): void;
}

export interface InMemoryRegister {
  /** Every version ever published, by city and identifier. */
  readonly versions: Map<string, CityVersionManifest>;
  /** The keys of what the parts of each version were made from, by city and identifier. */
  readonly partKeys: Map<string, Readonly<Record<string, string>>>;
  /** Which version of each city is published, by city. */
  readonly published: Map<string, string>;
}

/** Ten hours from ten in the morning, by a clock that is never changed. */
const OPENS = 10 * 3600;
const LASTS = 10 * 3600;

/** As the database orders the identifiers it issued: by their number. */
function byNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/** By locale, as the base lists names. */
function byLocale(names: readonly LocalizedName[]): LocalizedName[] {
  return [...names].sort((a, b) => (a.locale < b.locale ? -1 : a.locale > b.locale ? 1 : 0));
}

export function inMemoryBase(): InMemoryBase {
  const cities = new Map<string, City>();
  const areas = new Map<string, Area>();
  const names = new Map<string, readonly LocalizedName[]>();
  const places = new Map<string, Place>();
  const versions = new Map<string, CityVersionManifest>();
  const partKeys = new Map<string, Readonly<Record<string, string>>>();
  const published = new Map<string, string>();
  const log: string[] = [];
  // Nothing is sent through it: the doubles keep everything in memory.
  const tx = {} as Transaction;

  const placesOf = (cityId: string): Place[] =>
    [...places.values()]
      .filter((place) => place.cityId === cityId)
      .sort((a, b) => byNumber(a.placeId, b.placeId));

  /** The Place and every Territory above it, the nearest first. */
  const levelsOf = (placeId: string): Place[] => {
    const levels: Place[] = [];
    for (let at = places.get(placeId); at !== undefined && !levels.includes(at);) {
      levels.push(at);
      at = at.parentTerritoryId === null ? undefined : places.get(at.parentTerritoryId);
    }
    return levels;
  };

  const combinedOf = (placeId: string): CombinedAccessRules | null => {
    const levels = levelsOf(placeId);
    return levels.length === 0
      ? null
      : {
          placeId,
          levels: levels.map((level) => ({ placeId: level.placeId, rules: level.accessRules })),
          prices: [],
          pricesComplete: false,
          ticketRequired: null,
        };
  };

  /** Open ten hours of every day of the horizon where the Place says its hours are known. */
  const hoursOf = (place: Place, firstDay: string, days: number): ResolvedHours => {
    const first = dayNumberOf(firstDay) ?? 0;
    const bound = levelsOf(place.placeId).some(
      (level) => level.accessRules?.hoursConfidence === 'known',
    );

    return {
      placeId: place.placeId,
      confidence: place.accessRules?.hoursConfidence ?? 'unknown',
      intervals: bound
        ? Array.from({ length: days }, (_, day) => {
            const opensAt = (first + day) * SECONDS_PER_DAY + OPENS;
            return { opensAt, closesAt: opensAt + LASTS };
          })
        : null,
      warnsOfUnknownHours: false,
    };
  };

  return {
    log,
    putCity: (city, given = []) => {
      cities.set(city.cityId, city);
      names.set(`city ${city.cityId}`, byLocale(given));
    },
    putArea: (area, given = []) => {
      areas.set(area.areaId, area);
      names.set(`area ${area.areaId}`, byLocale(given));
    },
    putPlace: (place) => places.set(place.placeId, place),

    base: {
      findCity: (cityId) => Promise.resolve(cities.get(cityId) ?? null),
      placesOfCity: (cityId) => Promise.resolve(placesOf(cityId)),
      combinedAccessRulesOfCity: (cityId) => {
        const combined = new Map<string, CombinedAccessRules>();
        for (const place of placesOf(cityId)) {
          const rules = combinedOf(place.placeId);
          if (rules !== null) combined.set(place.placeId, rules);
        }
        return Promise.resolve(combined);
      },
      listKinds: () => Promise.resolve(placeKinds),
    },

    territories: {
      assignParents: (_tx, cityId) => {
        log.push(`assignParents ${cityId}`);
        return Promise.resolve(0);
      },
      territoriesWithoutEntrance: () => Promise.resolve([]),
      combinedAccessRules: (placeId) => Promise.resolve(combinedOf(placeId)),
      nestedPlacesRejectedAsStops: (cityId) =>
        Promise.resolve(
          placesOf(cityId)
            .filter((place) => place.parentTerritoryId !== null && place.manual)
            .map((place) => place.placeId),
        ),
    },

    hours: {
      putHolidayCalendarDays: () => Promise.resolve(),
      holidayCalendarDays: () => Promise.resolve([]),
      resolveHoursOfCity: (cityId, horizon) => {
        log.push(`resolveHoursOfCity ${cityId}`);
        return Promise.resolve(
          placesOf(cityId).map((place) => hoursOf(place, horizon.firstDay, horizon.days)),
        );
      },
      resolveHours: (placeId, horizon) => {
        const place = places.get(placeId);
        return Promise.resolve(
          place === undefined ? null : hoursOf(place, horizon.firstDay, horizon.days),
        );
      },
      // A build never previews hours: that is the console's.
      resolveHoursWith: () => Promise.reject(new Error('Not asked of a build.')),
    },

    unitOfWork: { run: (work) => work(tx) },

    register: {
      versions,
      partKeys,
      published,
      publish: (_tx, manifest, keys) => {
        log.push(`publish ${manifest.cityId}`);
        versions.set(`${manifest.cityId} ${manifest.versionId}`, manifest);
        if (
          keys !== null &&
          keys !== undefined &&
          !partKeys.has(`${manifest.cityId} ${manifest.versionId}`)
        ) {
          partKeys.set(`${manifest.cityId} ${manifest.versionId}`, keys);
        }
        if (published.get(manifest.cityId) === manifest.versionId) {
          return Promise.resolve('already-published');
        }
        published.set(manifest.cityId, manifest.versionId);
        return Promise.resolve('published');
      },
      publishedManifest: (cityId) => {
        const versionId = published.get(cityId);
        return Promise.resolve(
          versionId === undefined ? null : (versions.get(`${cityId} ${versionId}`) ?? null),
        );
      },
      publishedVersion: (cityId) => {
        const versionId = published.get(cityId);
        const manifest =
          versionId === undefined ? undefined : versions.get(`${cityId} ${versionId}`);
        return Promise.resolve(
          manifest === undefined
            ? null
            : { manifest, partKeys: partKeys.get(`${cityId} ${manifest.versionId}`) ?? null },
        );
      },
      manifestOfVersion: (cityId, versionId) =>
        Promise.resolve(versions.get(`${cityId} ${versionId}`) ?? null),
      knowsCity: (cityId) => Promise.resolve(cities.has(cityId)),
      listCities: () =>
        Promise.resolve(
          [...cities.values()]
            .sort((a, b) => (a.cityId < b.cityId ? -1 : 1))
            .map((city) => ({
              cityId: city.cityId,
              names: [...(names.get(`city ${city.cityId}`) ?? [])],
              regionId: city.regionId,
              timeZone: city.timeZone,
              languages: [...city.languages],
              boundary: city.boundary,
              versionId: published.get(city.cityId) ?? null,
              areas: [...areas.values()]
                .filter((area) => area.cityId === city.cityId)
                .sort((a, b) => (a.areaId < b.areaId ? -1 : 1))
                .map((area) => ({
                  areaId: area.areaId,
                  names: [...(names.get(`area ${area.areaId}`) ?? [])],
                  boundary: area.boundary,
                })),
            })),
        ),
    },
  };
}

export function rectangle(
  west: number,
  south: number,
  east: number,
  north: number,
): City['boundary'] {
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    ],
  };
}

/** An invented city at a point of open sea, in a zone whose name is no place. */
export function inventedCity(cityId: string, changes: Partial<City> = {}): City {
  return {
    cityId,
    regionId: 'province-a1',
    boundary: rectangle(0.1, 0.1, 0.2, 0.2),
    timeZone: 'Etc/GMT-3',
    holidayCalendarId: 'calendar-a',
    graphMarginMeters: 100,
    languages: ['eo', 'en'],
    ...changes,
  };
}

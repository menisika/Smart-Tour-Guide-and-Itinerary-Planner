import type { City } from '@promenade/contracts';

import { type NewPlace, newPlaceSchema } from '../base/places-base.ts';
import type { Seed, SeedPlace } from '../seed-format.ts';
import { problemLines } from './seed-files.ts';

/**
 * What the files of a seed must agree on, beyond what the format of each file
 * can say: an Entrance leads into a Territory of the seed, the city lies in a
 * region of the seed, a region is written after the region above it. It needs
 * no database, so a seed is found wrong before anything is written.
 */

/** The files of the seed do not agree with each other, or with the base they are loaded into. */
export class InconsistentSeedError extends Error {
  constructor(
    readonly seedDir: string,
    /** One line per problem, each starting with the name of its file. */
    readonly problems: readonly string[],
  ) {
    super(`The seed in ${seedDir} does not hold together:\n${problemLines(problems)}`);
    this.name = 'InconsistentSeedError';
  }
}

/**
 * A Place of a seed as the base takes a new Place: in the city of the seed
 * and its region, and with no parent — which Territory contains it is
 * computed from the boundaries, as for every other source of Places.
 */
export function newPlaceOf(place: SeedPlace, city: City): NewPlace {
  const { key: _key, ...attributes } = place;

  return { ...attributes, regionId: city.regionId, cityId: city.cityId, parentTerritoryId: null };
}

/** The values that occur more than once, each named once, in the order of their second occurrence. */
function writtenTwice(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) twice.add(value);
    seen.add(value);
  }

  return [...twice];
}

function regionProblems(seed: Seed): string[] {
  const problems: string[] = [];
  const written = new Set<string>();

  for (const region of seed.regions) {
    if (written.has(region.regionId)) {
      problems.push(`regions.json: the region "${region.regionId}" is written twice`);
      continue;
    }
    if (region.parentRegionId !== null && !written.has(region.parentRegionId)) {
      problems.push(
        `regions.json: the region "${region.regionId}" lies in "${region.parentRegionId}", which is not written before it`,
      );
    }
    written.add(region.regionId);
  }

  return problems;
}

function calendarProblems(seed: Seed): string[] {
  const ids = seed.holidayCalendars.map((calendar) => calendar.holidayCalendarId);
  const problems = writtenTwice(ids).map(
    (id) => `holiday-calendars.json: the calendar "${id}" is written twice`,
  );

  for (const calendar of seed.holidayCalendars) {
    for (const day of writtenTwice(calendar.days.map((one) => one.day))) {
      problems.push(
        `holiday-calendars.json: the calendar "${calendar.holidayCalendarId}" holds the day ${day} twice`,
      );
    }
  }

  return problems;
}

function cityProblems(seed: Seed, city: City): string[] {
  const problems: string[] = [];

  if (!seed.regions.some((region) => region.regionId === city.regionId)) {
    problems.push(
      `cities.json: the city "${city.cityId}" lies in the region "${city.regionId}", which regions.json does not hold`,
    );
  }
  if (
    !seed.holidayCalendars.some((calendar) => calendar.holidayCalendarId === city.holidayCalendarId)
  ) {
    problems.push(
      `cities.json: the city "${city.cityId}" follows the calendar "${city.holidayCalendarId}", which holiday-calendars.json does not hold`,
    );
  }

  return problems;
}

function areaProblems(seed: Seed, city: City): string[] {
  const problems = writtenTwice(seed.areas.map((area) => area.areaId)).map(
    (id) => `areas.json: the area "${id}" is written twice`,
  );
  const regions = new Set(seed.regions.map((region) => region.regionId));

  for (const area of seed.areas) {
    if (!regions.has(area.regionId)) {
      problems.push(
        `areas.json: the area "${area.areaId}" lies in the region "${area.regionId}", which regions.json does not hold`,
      );
    }
    if (area.cityId !== null && area.cityId !== city.cityId) {
      problems.push(
        `areas.json: the area "${area.areaId}" belongs to the city "${area.cityId}", which is not the city of the seed`,
      );
    }
  }

  return problems;
}

function placeProblems(seed: Seed, city: City): string[] {
  const problems: string[] = [];

  for (const place of seed.places) {
    const where = `places.json, "${place.key}"`;

    // What the base asks of a new Place, asked here so that the key is named.
    const asNew = newPlaceSchema.safeParse(newPlaceOf(place, city));
    if (!asNew.success) {
      for (const issue of asNew.error.issues) {
        problems.push(`${where}, ${issue.path.map(String).join('.')}: ${issue.message}`);
      }
    }

    // The base keeps one local name per Place by an index, which would not say which Place.
    const local = place.names.filter((name) => name.local).length;
    if (local > 1) {
      problems.push(`${where}, names: A Place has one local name; ${local} are marked local.`);
    }
  }

  return problems;
}

function entranceProblems(seed: Seed): string[] {
  const problems: string[] = [];
  const places = new Map(seed.places.map((place) => [place.key, place]));

  seed.entrances.forEach((entrance, index) => {
    const territory = places.get(entrance.territory);
    if (territory === undefined) {
      problems.push(
        `entrances.json, [${index}]: no Place of the seed has the key "${entrance.territory}"`,
      );
    } else if (territory.boundary === null) {
      problems.push(
        `entrances.json, [${index}]: the Place "${entrance.territory}" has no boundary, so it is not a Territory`,
      );
    }
  });

  return problems;
}

/** Every disagreement between the files of the seed, in the order of the files; empty when there is none. */
export function seedProblems(seed: Seed): string[] {
  // The format of `cities.json` asks for exactly one city.
  const [city] = seed.cities;
  if (city === undefined) return ['cities.json: a seed holds one city'];

  return [
    ...regionProblems(seed),
    ...calendarProblems(seed),
    ...cityProblems(seed, city),
    ...areaProblems(seed, city),
    ...placeProblems(seed, city),
    ...entranceProblems(seed),
  ];
}

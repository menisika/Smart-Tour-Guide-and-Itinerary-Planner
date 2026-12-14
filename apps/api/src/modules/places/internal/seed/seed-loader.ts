import { Inject, Injectable } from '@nestjs/common';

import { sql, type Transaction } from '../../../../platform/database/index.ts';
import {
  type HolidayCalendarDay,
  HOURS_API,
  type HoursApi,
  type SeedApi,
  type SeedSource,
  type SeedSummary,
} from '../../places.api.ts';
import { PlaceBoundaryRefusedError, PlacesBase } from '../base/places-base.ts';
import type { Seed } from '../seed-format.ts';
import { InconsistentSeedError, newPlaceOf, seedProblems } from './seed-checks.ts';
import { problemLines, readSeed } from './seed-files.ts';

/** What the loader asks of the base of Places. */
export type SeedBase = Pick<
  PlacesBase,
  | 'findCity'
  | 'findAreaIds'
  | 'listRegions'
  | 'listKinds'
  | 'addHolidayCalendar'
  | 'addRegion'
  | 'addRegionNames'
  | 'addCity'
  | 'addCityNames'
  | 'addArea'
  | 'addAreaNames'
  | 'createPlaces'
  | 'addEntrances'
>;

/** What the loader asks of the part of the module that keeps the calendars. */
export type SeedCalendars = Pick<HoursApi, 'putHolidayCalendarDays' | 'holidayCalendarDays'>;

/**
 * The base already holds something the seed would write: the city of the
 * seed, an area of it, or a region or a calendar the seed states otherwise
 * than the base holds it. A seed is loaded beside the cities the base holds
 * and never merged into one: what is there stays as it is.
 */
export class SeedNotIntoEmptyBaseError extends Error {
  constructor(
    readonly seedDir: string,
    /** What the base holds already, one phrase each: `the city "…"`. */
    readonly held: readonly string[],
  ) {
    super(
      `The seed in ${seedDir} is not loaded: the base already holds\n${problemLines(held)}\n` +
        'A seed is loaded beside the cities of the base, never merged into one.',
    );
    this.name = 'SeedNotIntoEmptyBaseError';
  }
}

/** The base refused a Place of the seed. The unit of work is lost with it. */
export class SeedPlaceRefusedError extends Error {
  constructor(
    /** The key of the Place in `places.json`. */
    readonly key: string,
    cause: unknown,
  ) {
    super(
      `The base refused the Place "${key}" of the seed: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = 'SeedPlaceRefusedError';
  }
}

/** What of a seed the base holds already, and what of that it shares as it is. */
interface HeldAlready {
  /** What the seed would write over, one phrase each: the seed is refused for these. */
  readonly held: readonly string[];
  /** The regions the base holds as the seed states them: taken as they are. */
  readonly sharedRegions: ReadonlySet<string>;
  /** The calendars the base holds with the days the seed states: taken as they are. */
  readonly sharedCalendars: ReadonlySet<string>;
}

/** Whether two lists of days of a calendar say the same, in whatever order. */
function sameDays(a: readonly HolidayCalendarDay[], b: readonly HolidayCalendarDay[]): boolean {
  const written = (days: readonly HolidayCalendarDay[]) =>
    days.map(({ day, kind }) => `${day} ${kind}`).sort();
  const [first, second] = [written(a), written(b)];

  return first.length === second.length && first.every((one, index) => one === second[index]);
}

/**
 * Loads a city from a seed straight into the base of Places, with no Source
 * in between (S1.1-02): the fixed town of the local environment, and any city
 * a command writes in the same format — the first city of S1.1-10 among them.
 *
 * It knows no city. It reads the seed, refuses one whose files do not agree,
 * and loads it beside the cities the base holds already (S1.1-10). It refuses
 * a seed of a city the base holds, or of an area it holds; a region or a
 * calendar the base holds is shared — two cities of one country lie in one
 * region and follow one calendar — and is taken as it is, unless the seed
 * states it otherwise, which is refused too: a seed is never merged.
 *
 * Then it writes each thing after what it refers to: the calendars and the
 * regions that are new, the city and its areas with their names in every
 * language, the Places — all of them in a handful of statements, in the
 * order of their file, so the identifiers the base issues rise in that order
 * — and the Entrances. No parent is written:
 * `TerritoriesApi.assignParents` computes them afterwards.
 *
 * Everything is written in the caller's unit of work, so a seed is loaded
 * whole or not at all.
 */
@Injectable()
export class SeedLoader implements SeedApi {
  constructor(
    @Inject(PlacesBase) private readonly base: SeedBase,
    @Inject(HOURS_API) private readonly calendars: SeedCalendars,
  ) {}

  async ensureSeedLoaded(
    tx: Transaction,
    source: SeedSource,
  ): Promise<{ readonly cityId: string; readonly loaded: boolean }> {
    const { seed, seedDir } = await seedOfSource(source);
    const [city] = seed.cities;
    if (city === undefined) throw new InconsistentSeedError(seedDir, seedProblems(seed));
    if ((await this.base.findCity(city.cityId)) !== null) {
      // A base loaded before the names of cities and areas were kept (S1.1-10),
      // or of regions (S1.3-08), takes the names it lacks from its seed; a
      // name it holds stays as it is.
      for (const { regionId, names } of seed.regions) {
        if (names !== undefined && names.length > 0) {
          await this.base.addRegionNames(tx, regionId, names);
        }
      }
      await this.base.addCityNames(tx, city.cityId, city.names);
      for (const area of seed.areas) await this.base.addAreaNames(tx, area.areaId, area.names);
      return { cityId: city.cityId, loaded: false };
    }

    const summary = await this.loadSeed(tx, { seed, origin: seedDir });
    return { cityId: summary.cityId, loaded: true };
  }

  async ensureFrameLoaded(
    tx: Transaction,
    source: SeedSource,
  ): Promise<{ readonly cityId: string; readonly loaded: boolean }> {
    const { seed, seedDir } = await seedOfSource(source);
    return this.ensureSeedLoaded(tx, {
      seed: { ...seed, places: [], entrances: [] },
      origin: `the frame of ${seedDir}`,
    });
  }

  async loadSeed(tx: Transaction, source: SeedSource): Promise<SeedSummary> {
    const { seed, seedDir } = await seedOfSource(source);
    const [city] = seed.cities;
    const problems = seedProblems(seed);
    if (city === undefined || problems.length > 0)
      throw new InconsistentSeedError(seedDir, problems);

    const { held, sharedRegions, sharedCalendars } = await this.heldAlready(tx, seed);
    if (held.length > 0) throw new SeedNotIntoEmptyBaseError(seedDir, held);

    const unknownKinds = await this.unknownKinds(seed);
    if (unknownKinds.length > 0) throw new InconsistentSeedError(seedDir, unknownKinds);

    for (const calendar of seed.holidayCalendars) {
      if (sharedCalendars.has(calendar.holidayCalendarId)) continue;
      await this.base.addHolidayCalendar(tx, calendar.holidayCalendarId);
      await this.calendars.putHolidayCalendarDays(tx, calendar.holidayCalendarId, calendar.days);
    }
    for (const region of seed.regions) {
      // A region shared with a city the base holds takes the names it lacks.
      if (sharedRegions.has(region.regionId)) {
        if (region.names !== undefined && region.names.length > 0) {
          await this.base.addRegionNames(tx, region.regionId, region.names);
        }
      } else {
        await this.base.addRegion(tx, region);
      }
    }
    const { names: cityNames, ...cityItself } = city;
    await this.base.addCity(tx, cityItself);
    await this.base.addCityNames(tx, city.cityId, cityNames);
    for (const { names: areaNames, ...area } of seed.areas) {
      await this.base.addArea(tx, area);
      await this.base.addAreaNames(tx, area.areaId, areaNames);
    }

    const issued = await this.base
      .createPlaces(
        tx,
        seed.places.map((place) => newPlaceOf(place, city)),
      )
      .catch((error: unknown) => {
        // The base tells a boundary it refuses before it writes anything, by position.
        const refused =
          error instanceof PlaceBoundaryRefusedError ? seed.places[error.index] : undefined;
        throw refused === undefined ? error : new SeedPlaceRefusedError(refused.key, error);
      });
    const placeIds = new Map(seed.places.map((place, index) => [place.key, issued[index] ?? '']));

    const entrances = seed.entrances.map((entrance) => {
      const territoryId = placeIds.get(entrance.territory);
      if (territoryId === undefined) {
        // Out of reach: `seedProblems` has found every Entrance its Territory.
        throw new InconsistentSeedError(seedDir, [
          `entrances.json: no Place of the seed has the key "${entrance.territory}"`,
        ]);
      }
      return { territoryId, location: entrance.location };
    });
    await this.base.addEntrances(tx, entrances);

    return {
      cityId: city.cityId,
      places: seed.places.length,
      territories: seed.places.filter((place) => place.boundary !== null).length,
      entrances: seed.entrances.length,
      placeIds: Object.fromEntries(placeIds),
    };
  }

  /**
   * What of the seed the base holds already. Its city and its areas are the
   * seed's own and are refused when the base holds them; a region or a
   * calendar may be shared with the cities the base holds, and is refused
   * only when the seed states it otherwise.
   */
  private async heldAlready(tx: Transaction, seed: Seed): Promise<HeldAlready> {
    const held: string[] = [];

    for (const city of seed.cities) {
      if ((await this.base.findCity(city.cityId)) !== null) held.push(`the city "${city.cityId}"`);
    }

    const areasInBase = await this.base.findAreaIds(seed.areas.map((area) => area.areaId));
    for (const areaId of areasInBase) held.push(`the area "${areaId}"`);

    const regionsInBase = new Map(
      (await this.base.listRegions()).map((region) => [region.regionId, region.parentRegionId]),
    );
    const sharedRegions = new Set<string>();
    for (const region of seed.regions) {
      if (!regionsInBase.has(region.regionId)) continue;
      const parentInBase = regionsInBase.get(region.regionId) ?? null;
      if (parentInBase === region.parentRegionId) {
        sharedRegions.add(region.regionId);
      } else {
        held.push(
          `the region "${region.regionId}" in ${parentInBase === null ? 'no region' : `"${parentInBase}"`}, ` +
            `where the seed puts it in ${region.parentRegionId === null ? 'no region' : `"${region.parentRegionId}"`}`,
        );
      }
    }

    const calendarIds = seed.holidayCalendars.map((calendar) => calendar.holidayCalendarId);
    const calendarsInBase = await tx.query<{ holiday_calendar_id: string }>(sql`
      select holiday_calendar_id
        from places.holiday_calendar
       where holiday_calendar_id = any(${calendarIds}::text[])
       order by holiday_calendar_id
    `);
    const sharedCalendars = new Set<string>();
    for (const { holiday_calendar_id: calendarId } of calendarsInBase.rows) {
      const stated = seed.holidayCalendars.find(
        (calendar) => calendar.holidayCalendarId === calendarId,
      );
      const kept = await this.calendars.holidayCalendarDays(calendarId);
      if (stated !== undefined && sameDays(stated.days, kept)) {
        sharedCalendars.add(calendarId);
      } else {
        held.push(`the calendar "${calendarId}" with other days than the seed states`);
      }
    }

    return { held, sharedRegions, sharedCalendars };
  }

  /** The Places of the seed whose kind the base does not keep: a kind is a row, not a type. */
  private async unknownKinds(seed: Seed): Promise<string[]> {
    const kinds = new Set((await this.base.listKinds()).map((kind) => kind.kindId));

    return seed.places
      .filter((place) => !kinds.has(place.kindId))
      .map(
        (place) => `places.json, "${place.key}": the base keeps no kind of Place "${place.kindId}"`,
      );
  }
}

/** The seed of a source, and what messages call it. */
async function seedOfSource(source: SeedSource): Promise<{ seed: Seed; seedDir: string }> {
  return typeof source === 'string'
    ? { seed: await readSeed(source), seedDir: source }
    : { seed: source.seed, seedDir: source.origin };
}

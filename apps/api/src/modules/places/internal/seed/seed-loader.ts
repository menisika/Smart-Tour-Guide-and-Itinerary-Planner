import { Inject, Injectable } from '@nestjs/common';

import { sql, type Transaction } from '../../../../platform/database/index.ts';
import {
  HOURS_API,
  type HoursApi,
  type SeedApi,
  type SeedSource,
  type SeedSummary,
} from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import type { Seed } from '../seed-format.ts';
import { InconsistentSeedError, newPlaceOf, seedProblems } from './seed-checks.ts';
import { problemLines, readSeed } from './seed-files.ts';

/** What the loader asks of the base of Places. */
export type SeedBase = Pick<
  PlacesBase,
  | 'findCity'
  | 'listRegions'
  | 'listKinds'
  | 'addHolidayCalendar'
  | 'addRegion'
  | 'addCity'
  | 'addArea'
  | 'createPlace'
  | 'addEntrance'
>;

/** What the loader asks of the part of the module that keeps the calendars. */
export type SeedCalendars = Pick<HoursApi, 'putHolidayCalendarDays'>;

/**
 * The base already holds something the seed would write. A seed is loaded
 * into an empty place and never merged: what is there stays as it is.
 */
export class SeedNotIntoEmptyBaseError extends Error {
  constructor(
    readonly seedDir: string,
    /** What the base holds already, one phrase each: `the city "…"`. */
    readonly held: readonly string[],
  ) {
    super(
      `The seed in ${seedDir} is not loaded: the base already holds\n${problemLines(held)}\n` +
        'A seed is loaded into an empty place, never merged.',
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

/**
 * Loads a town from a seed straight into the base of Places, with no Source
 * in between (S1.1-02): the fixed town of the local environment, and any city
 * a command writes in the same format.
 *
 * It knows no city. It reads the folder, refuses a seed whose files do not
 * agree or whose city, regions or calendars the base already holds, and then
 * writes each thing after what it refers to. Places are written in the order
 * of their file, so the identifiers the base issues rise in that order. No
 * parent is written: `TerritoriesApi.assignParents` computes them afterwards.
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
      return { cityId: city.cityId, loaded: false };
    }

    const summary = await this.loadSeed(tx, { seed, origin: seedDir });
    return { cityId: summary.cityId, loaded: true };
  }

  async loadSeed(tx: Transaction, source: SeedSource): Promise<SeedSummary> {
    const { seed, seedDir } = await seedOfSource(source);
    const [city] = seed.cities;
    const problems = seedProblems(seed);
    if (city === undefined || problems.length > 0)
      throw new InconsistentSeedError(seedDir, problems);

    const held = await this.heldAlready(tx, seed);
    if (held.length > 0) throw new SeedNotIntoEmptyBaseError(seedDir, held);

    const unknownKinds = await this.unknownKinds(seed);
    if (unknownKinds.length > 0) throw new InconsistentSeedError(seedDir, unknownKinds);

    for (const calendar of seed.holidayCalendars) {
      await this.base.addHolidayCalendar(tx, calendar.holidayCalendarId);
      await this.calendars.putHolidayCalendarDays(tx, calendar.holidayCalendarId, calendar.days);
    }
    for (const region of seed.regions) await this.base.addRegion(tx, region);
    // The names of the city and its areas are kept by the lane of S1.1-10
    // that loads a city beside others; until then the base takes the rest.
    const { names: _cityNames, ...cityWithoutNames } = city;
    await this.base.addCity(tx, cityWithoutNames);
    for (const { names: _areaNames, ...area } of seed.areas) await this.base.addArea(tx, area);

    const placeIds = new Map<string, string>();
    for (const place of seed.places) {
      try {
        const stored = await this.base.createPlace(tx, newPlaceOf(place, city));
        placeIds.set(place.key, stored.placeId);
      } catch (error) {
        throw new SeedPlaceRefusedError(place.key, error);
      }
    }

    for (const entrance of seed.entrances) {
      const territoryId = placeIds.get(entrance.territory);
      if (territoryId === undefined) {
        // Out of reach: `seedProblems` has found every Entrance its Territory.
        throw new InconsistentSeedError(seedDir, [
          `entrances.json: no Place of the seed has the key "${entrance.territory}"`,
        ]);
      }
      await this.base.addEntrance(tx, territoryId, entrance.location);
    }

    return {
      cityId: city.cityId,
      places: seed.places.length,
      territories: seed.places.filter((place) => place.boundary !== null).length,
      entrances: seed.entrances.length,
      placeIds: Object.fromEntries(placeIds),
    };
  }

  /** What of the seed the base holds already: its city, its regions, its calendars. */
  private async heldAlready(tx: Transaction, seed: Seed): Promise<string[]> {
    const held: string[] = [];

    for (const city of seed.cities) {
      if ((await this.base.findCity(city.cityId)) !== null) held.push(`the city "${city.cityId}"`);
    }

    const regionsInBase = new Set((await this.base.listRegions()).map((region) => region.regionId));
    for (const region of seed.regions) {
      if (regionsInBase.has(region.regionId)) held.push(`the region "${region.regionId}"`);
    }

    const calendarIds = seed.holidayCalendars.map((calendar) => calendar.holidayCalendarId);
    const calendarsInBase = await tx.query<{ holiday_calendar_id: string }>(sql`
      select holiday_calendar_id
        from places.holiday_calendar
       where holiday_calendar_id = any(${calendarIds}::text[])
       order by holiday_calendar_id
    `);
    for (const row of calendarsInBase.rows) held.push(`the calendar "${row.holiday_calendar_id}"`);

    return held;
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

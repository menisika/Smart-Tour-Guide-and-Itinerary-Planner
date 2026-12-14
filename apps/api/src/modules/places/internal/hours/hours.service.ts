import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { Database, sql, type Transaction } from '../../../../platform/database/index.ts';
import {
  type AccessRules,
  type HolidayCalendarDay,
  type HoursApi,
  type HoursHorizon,
  type PlaceExperience,
  type ResolvedHours,
  TERRITORIES_API,
  type TerritoriesApi,
} from '../../places.api.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { type CityTime, placeResolver, readHorizon } from './place-hours.ts';

/** The days of a calendar as they are stored: each day once, of one kind. */
const holidayCalendarDaysSchema = z
  .array(
    z.strictObject({
      day: z.iso.date(),
      kind: z.enum(['holiday', 'working-day']),
    }),
  )
  .refine(
    (days) => new Set(days.map((one) => one.day)).size === days.length,
    'A day of a calendar is of one kind.',
  );

/** The base keeps no holiday calendar with this identifier. */
export class UnknownHolidayCalendarError extends Error {
  constructor(readonly holidayCalendarId: string) {
    super(`The base keeps no holiday calendar "${holidayCalendarId}".`);
    this.name = 'UnknownHolidayCalendarError';
  }
}

interface CityRow {
  time_zone: string;
  holiday_calendar_id: string;
}

interface PlaceRow {
  place_id: string;
  experience: PlaceExperience;
}

/** A Place with the zone and the calendar of its city; both are empty outside every city. */
interface PlaceInItsCityRow extends PlaceRow {
  time_zone: string | null;
  holiday_calendar_id: string | null;
}

/**
 * The calendar of a city, and the opening hours of its Places as absolute
 * intervals (ADR-0029, points 1, 2 and 8).
 *
 * Everything that tells one city from another is read from its rows: the time
 * zone, the calendar it refers to, and whether a Place is visited inside. The
 * rules that bind a Place come from the tree of Territories, through its
 * interface; how they turn into intervals is `place-hours.ts`.
 */
@Injectable()
export class HoursService implements HoursApi {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(TERRITORIES_API) private readonly territories: TerritoriesApi,
  ) {}

  async putHolidayCalendarDays(
    tx: Transaction,
    holidayCalendarId: string,
    days: readonly HolidayCalendarDay[],
  ): Promise<void> {
    const given = holidayCalendarDaysSchema.parse(days);

    // Held until the unit of work ends, so that two replacements of the same
    // calendar follow one another instead of leaving a mix of their days.
    const known = await tx.query(sql`
      select holiday_calendar_id
        from places.holiday_calendar
       where holiday_calendar_id = ${holidayCalendarId}
         for no key update
    `);
    if (known.rowCount === 0) throw new UnknownHolidayCalendarError(holidayCalendarId);

    await tx.query(sql`
      delete from places.holiday_calendar_day where holiday_calendar_id = ${holidayCalendarId}
    `);
    if (given.length === 0) return;

    await tx.query(sql`
      insert into places.holiday_calendar_day (holiday_calendar_id, day, kind)
      select ${holidayCalendarId}::text, given.day::date, given.kind
        from jsonb_to_recordset(${JSON.stringify(given)}::jsonb) as given(day text, kind text)
    `);
  }

  async holidayCalendarDays(holidayCalendarId: string): Promise<readonly HolidayCalendarDay[]> {
    // Written by the database: a date read into the runtime would pass
    // through the zone of the process.
    const found = await this.database.query<{ written: string; kind: HolidayCalendarDay['kind'] }>(
      sql`
        select to_char(day, 'YYYY-MM-DD') as written, kind
          from places.holiday_calendar_day
         where holiday_calendar_id = ${holidayCalendarId}
         order by day
      `,
    );

    return found.rows.map((row) => ({ day: row.written, kind: row.kind }));
  }

  async resolveHoursOfCity(
    cityId: string,
    horizon: HoursHorizon,
  ): Promise<readonly ResolvedHours[]> {
    readHorizon(horizon);

    const cities = await this.database.query<CityRow>(sql`
      select time_zone, holiday_calendar_id from places.city where city_id = ${cityId}
    `);
    const [city] = cities.rows;
    if (city === undefined) return [];

    const places = await this.database.query<PlaceRow>(sql`
      select place_id, experience
        from places.place
       where city_id = ${cityId} and merged_into_place_id is null and removed_at is null
       order by place_id
    `);
    const resolve = placeResolver(await this.timeOf(city), horizon);

    const resolved: ResolvedHours[] = [];
    for (const place of places.rows) resolved.push(resolve(await this.toResolve(place)));
    return resolved;
  }

  async resolveHours(placeId: string, horizon: HoursHorizon): Promise<ResolvedHours | null> {
    return this.resolveOne(placeId, horizon, undefined);
  }

  async resolveHoursWith(
    placeId: string,
    horizon: HoursHorizon,
    own: Pick<AccessRules, 'openingHours' | 'hoursConfidence'> | null,
  ): Promise<ResolvedHours | null> {
    return this.resolveOne(placeId, horizon, own);
  }

  /** One Place's hours; with `own` other than `undefined`, its own hours are those, the rest of its rules as they are. */
  private async resolveOne(
    placeId: string,
    horizon: HoursHorizon,
    own: Pick<AccessRules, 'openingHours' | 'hoursConfidence'> | null | undefined,
  ): Promise<ResolvedHours | null> {
    readHorizon(horizon);

    const key = issuedKeyOf(placeId);
    if (key === null) return null;

    const found = await this.database.query<PlaceInItsCityRow>(sql`
      select place.place_id, place.experience, city.time_zone, city.holiday_calendar_id
        from places.place place
        left join places.city city on city.city_id = place.city_id
       where place.place_id = ${key}::bigint
    `);
    const [place] = found.rows;
    if (place === undefined) return null;

    // A Place outside every city has no zone and no calendar to be read in.
    const city =
      place.time_zone === null || place.holiday_calendar_id === null
        ? null
        : await this.timeOf({
            time_zone: place.time_zone,
            holiday_calendar_id: place.holiday_calendar_id,
          });

    const toResolve = await this.toResolve(place);
    if (own === undefined) return placeResolver(city, horizon)(toResolve);
    const [first, ...above] = toResolve.levels;
    const rules: AccessRules = {
      openingHours: own?.openingHours ?? null,
      hoursConfidence: own?.openingHours == null ? 'unknown' : own.hoursConfidence,
      price: first?.rules?.price ?? null,
      ticketRequired: first?.rules?.ticketRequired ?? null,
    };
    return placeResolver(
      city,
      horizon,
    )({ ...toResolve, levels: [{ placeId: place.place_id, rules }, ...above] });
  }

  private async timeOf(city: CityRow): Promise<CityTime> {
    return {
      timeZone: city.time_zone,
      calendarDays: await this.holidayCalendarDays(city.holiday_calendar_id),
    };
  }

  private async toResolve(place: PlaceRow) {
    const combined = await this.territories.combinedAccessRules(place.place_id);

    return {
      placeId: place.place_id,
      experience: place.experience,
      levels: combined?.levels ?? [],
    };
  }
}

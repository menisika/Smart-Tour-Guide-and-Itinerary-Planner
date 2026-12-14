import { Inject, Injectable } from '@nestjs/common';
import {
  type Area,
  areaSchema,
  type City,
  citySchema,
  type Entrance,
  entranceSchema,
  type GeoPoint,
  geoPointSchema,
  type LocalizedName,
  localizedNameSchema,
  localizedNamesSchema,
  type Place,
  placeExperienceSchema,
  type PlaceKind,
  placeKindSchema,
  type PlaceName,
  placeNameSchema,
  placeSchema,
  type PlaceThemeScore,
  placeThemeScoreSchema,
  type Region,
  regionSchema,
} from '@promenade/contracts';
import { z } from 'zod';

import {
  Database,
  type Queryable,
  sql,
  type Transaction,
} from '../../../../platform/database/index.ts';
import type { CombinedAccessRules } from '../../places.api.ts';
import { combinedAccessRulesOfCity } from './city-access-rules.ts';
import { issuedKeyOf } from './place-key.ts';
import type { PlaceReferences } from './provenance.ts';
import { isTimeZone } from './time-zone.ts';

/**
 * A Place before the base has issued its identifier. Two attributes may be
 * left out: without `experience` the Place is seen from outside or visited
 * inside as its kind says (ADR-0029, point 8), and without `curatorSelected`
 * it is not selected — only a Curator says otherwise (`PLC-6`).
 */
export const newPlaceSchema = placeSchema
  .unwrap()
  .omit({ placeId: true, experience: true, curatorSelected: true, tags: true })
  .extend({
    experience: placeExperienceSchema.optional(),
    curatorSelected: z.boolean().optional(),
    /** The tags of the source; none when left out. */
    tags: placeSchema.unwrap().shape.tags.optional(),
  })
  .readonly();
export type NewPlace = z.infer<typeof newPlaceSchema>;

/** The city names a time zone the runtime cannot compute in. */
export class UnknownTimeZoneError extends Error {
  constructor(readonly timeZone: string) {
    super(`"${timeZone}" is not a time zone of the IANA database.`);
    this.name = 'UnknownTimeZoneError';
  }
}

/** The kind is not a row of the kinds the base keeps. */
export class UnknownPlaceKindError extends Error {
  constructor(readonly kindId: string) {
    super(`The base keeps no kind of Place "${kindId}".`);
    this.name = 'UnknownPlaceKindError';
  }
}

/** No Place has this identifier. */
export class UnknownPlaceError extends Error {
  constructor(readonly placeId: string) {
    super(`No Place has the identifier "${placeId}".`);
    this.name = 'UnknownPlaceError';
  }
}

/** How many Places the base keeps in a region and, within it, in a city or outside every city. */
export interface PlaceCount {
  readonly regionId: string;
  /** `null` for the Places of the region that belong to no city. */
  readonly cityId: string | null;
  readonly places: number;
}

/** An Entrance belongs to a Territory: a Place with a boundary. */
export class NotATerritoryError extends Error {
  constructor(readonly placeId: string) {
    super(`"${placeId}" is not a Territory: no Place with a boundary has this identifier.`);
    this.name = 'NotATerritoryError';
  }
}

/**
 * The boundary of a new Place is not one the base keeps: it crosses itself,
 * or it is empty. Told before anything is written, with the position of the
 * Place among those given, so that whoever gave them can name it.
 */
export class PlaceBoundaryRefusedError extends Error {
  constructor(
    /** The position of the Place among those given, from 0. */
    readonly index: number,
    /** What the database says is wrong with it. */
    readonly reason: string,
  ) {
    super(`The boundary of the new Place at position ${index} is not valid: ${reason}.`);
    this.name = 'PlaceBoundaryRefusedError';
  }
}

/** An Entrance to add, at the Territory it leads into. */
export interface NewEntrance {
  readonly territoryId: string;
  readonly location: GeoPoint;
}

/** As the base issues identifiers: whole numbers, compared as numbers. */
function byIssuedNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

interface CityRow {
  city_id: string;
  region_id: string;
  boundary: unknown;
  time_zone: string;
  holiday_calendar_id: string;
  graph_margin_meters: number;
  languages: string[];
}

interface AreaRow {
  area_id: string;
  region_id: string;
  city_id: string | null;
  boundary: unknown;
  opened_to_curator: boolean;
}

interface PlaceRow {
  place_id: string;
  region_id: string;
  city_id: string | null;
  kind_id: string;
  experience: string;
  status: string;
  typical_visit_seconds: number;
  parent_territory_id: string | null;
  manual: boolean;
  trigger_radius_meters: number | null;
  hidden: boolean;
  curator_selected: boolean;
  tags: unknown;
  theme_scores: unknown;
  longitude: number;
  latitude: number;
  boundary: unknown;
  names: unknown;
  access_rules: unknown;
  parking: unknown;
}

interface EntranceRow {
  entrance_id: string;
  territory_id: string;
  longitude: number;
  latitude: number;
}

function cityOf(row: CityRow): City {
  return citySchema.parse({
    cityId: row.city_id,
    regionId: row.region_id,
    boundary: row.boundary,
    timeZone: row.time_zone,
    holidayCalendarId: row.holiday_calendar_id,
    graphMarginMeters: row.graph_margin_meters,
    languages: row.languages,
  });
}

function areaOf(row: AreaRow): Area {
  return areaSchema.parse({
    areaId: row.area_id,
    regionId: row.region_id,
    cityId: row.city_id,
    boundary: row.boundary,
    openedToCurator: row.opened_to_curator,
  });
}

function placeOf(row: PlaceRow): Place {
  return placeSchema.parse({
    placeId: row.place_id,
    regionId: row.region_id,
    cityId: row.city_id,
    kindId: row.kind_id,
    experience: row.experience,
    status: row.status,
    typicalVisitSeconds: row.typical_visit_seconds,
    parentTerritoryId: row.parent_territory_id,
    manual: row.manual,
    triggerRadiusMeters: row.trigger_radius_meters,
    hidden: row.hidden,
    curatorSelected: row.curator_selected,
    tags: row.tags,
    themeScores: row.theme_scores,
    location: { latitude: row.latitude, longitude: row.longitude },
    boundary: row.boundary,
    names: row.names,
    accessRules: row.access_rules,
    parking: row.parking,
  });
}

function entranceOf(row: EntranceRow): Entrance {
  return entranceSchema.parse({
    entranceId: row.entrance_id,
    territoryId: row.territory_id,
    location: { latitude: row.latitude, longitude: row.longitude },
  });
}

/**
 * The tables of the base of Places: regions, cities, areas, the kinds, and
 * the Place with its names, themes, Access Rules, parking points and Entrances
 * (specification §3.2; ADR-0030).
 *
 * It reads and writes rows as the shapes of `packages/contracts`, and knows no
 * city: which cities exist, where they lie, their time zones, calendars and
 * languages are rows it is handed (`PLC-8`, `NFR-21`).
 *
 * Writing takes the transaction of the caller's unit of work. Nothing here
 * writes a change record: after its first gathering a Place is changed
 * through change records only (ADR-0031, point 1), which arrive with them.
 */
@Injectable()
export class PlacesBase {
  constructor(@Inject(Database) private readonly database: Database) {}

  // ── Regions, cities, areas ────────────────────────────────────────────────

  /** Adds a calendar of public holidays for cities to refer to; its days are data of their own. */
  async addHolidayCalendar(tx: Transaction, holidayCalendarId: string): Promise<void> {
    await tx.query(
      sql`insert into places.holiday_calendar (holiday_calendar_id) values (${holidayCalendarId})`,
    );
  }

  /**
   * Adds a region, with its names when it has them. The region above it, if
   * it names one, is in the base already.
   */
  async addRegion(tx: Transaction, region: Region): Promise<void> {
    const row = regionSchema.parse(region);

    await tx.query(sql`
      insert into places.region (region_id, parent_region_id)
      values (${row.regionId}, ${row.parentRegionId})
    `);
    await this.addRegionNames(tx, row.regionId, row.names ?? []);
  }

  /**
   * Adds the names of a region, one per language (S1.3-08): what a person
   * reads where the console counts the Places of a country or a region. A
   * language it has a name in keeps that name; a region the base does not
   * hold gets none.
   */
  async addRegionNames(
    tx: Transaction,
    regionId: string,
    names: readonly LocalizedName[],
  ): Promise<void> {
    const given = localizedNamesSchema.parse(names);
    if (given.length === 0) return;

    await tx.query(sql`
      insert into places.region_name (region_id, locale, name)
      select ${regionId}::text, given.locale, given.name
        from jsonb_to_recordset(${JSON.stringify(given)}::jsonb) as given(locale text, name text)
       where exists (select 1 from places.region held where held.region_id = ${regionId})
      on conflict (region_id, locale) do nothing
    `);
  }

  /** The regions, each with its names in ascending order of language when it has any. */
  async listRegions(): Promise<readonly Region[]> {
    const found = await this.database.query<{
      region_id: string;
      parent_region_id: string | null;
      names: { locale: string; name: string }[] | null;
    }>(sql`
      select region.region_id, region.parent_region_id,
             (select jsonb_agg(jsonb_build_object('locale', named.locale, 'name', named.name)
                               order by named.locale)
                from places.region_name named
               where named.region_id = region.region_id) as names
        from places.region region
       order by region.region_id
    `);

    return found.rows.map((row) =>
      regionSchema.parse({
        regionId: row.region_id,
        parentRegionId: row.parent_region_id,
        ...(row.names === null ? {} : { names: row.names }),
      }),
    );
  }

  /** Adds a city. Its region and its holiday calendar are in the base already. */
  async addCity(tx: Transaction, city: City): Promise<void> {
    const row = citySchema.parse(city);
    if (!isTimeZone(row.timeZone)) throw new UnknownTimeZoneError(row.timeZone);

    await tx.query(sql`
      insert into places.city
        (city_id, region_id, boundary, time_zone, holiday_calendar_id, graph_margin_meters, languages)
      values (
        ${row.cityId},
        ${row.regionId},
        ST_GeomFromGeoJSON(${JSON.stringify(row.boundary)}::text),
        ${row.timeZone},
        ${row.holidayCalendarId},
        ${row.graphMarginMeters},
        ${[...row.languages]}
      )
    `);
  }

  async findCity(cityId: string): Promise<City | null> {
    const found = await this.database.query<CityRow>(sql`
      select city_id, region_id, ST_AsGeoJSON(boundary, 15)::jsonb as boundary, time_zone,
             holiday_calendar_id, graph_margin_meters, languages
        from places.city
       where city_id = ${cityId}
    `);
    const [row] = found.rows;

    return row === undefined ? null : cityOf(row);
  }

  async listCities(): Promise<readonly City[]> {
    const found = await this.database.query<CityRow>(sql`
      select city_id, region_id, ST_AsGeoJSON(boundary, 15)::jsonb as boundary, time_zone,
             holiday_calendar_id, graph_margin_meters, languages
        from places.city
       order by city_id
    `);

    return found.rows.map(cityOf);
  }

  /**
   * Adds an area. Its region is in the base already, and its city if it names
   * one; nothing asks that its boundary lie inside that city's (`NFR-37`).
   */
  async addArea(tx: Transaction, area: Area): Promise<void> {
    const row = areaSchema.parse(area);

    await tx.query(sql`
      insert into places.area (area_id, region_id, city_id, boundary, opened_to_curator)
      values (
        ${row.areaId},
        ${row.regionId},
        ${row.cityId},
        ST_GeomFromGeoJSON(${JSON.stringify(row.boundary)}::text),
        ${row.openedToCurator}
      )
    `);
  }

  async findArea(areaId: string): Promise<Area | null> {
    const found = await this.database.query<AreaRow>(sql`
      select area_id, region_id, city_id, ST_AsGeoJSON(boundary, 15)::jsonb as boundary,
             opened_to_curator
        from places.area
       where area_id = ${areaId}
    `);
    const [row] = found.rows;

    return row === undefined ? null : areaOf(row);
  }

  /** The areas the base holds of these, in ascending order of identifier. */
  async findAreaIds(areaIds: readonly string[]): Promise<readonly string[]> {
    const found = await this.database.query<{ area_id: string }>(sql`
      select area_id from places.area where area_id = any(${[...areaIds]}::text[]) order by area_id
    `);

    return found.rows.map((row) => row.area_id);
  }

  // ── Names of cities and areas (S1.1-10) ───────────────────────────────────

  /**
   * Adds the names of a city, one per language (`PLC-8`): what a person reads
   * where a request names the city. Which languages it has is data. A
   * language the city has a name in already keeps that name.
   */
  async addCityNames(
    tx: Transaction,
    cityId: string,
    names: readonly LocalizedName[],
  ): Promise<void> {
    const given = localizedNamesSchema.parse(names);
    if (given.length === 0) return;

    await tx.query(sql`
      insert into places.city_name (city_id, locale, name)
      select ${cityId}::text, given.locale, given.name
        from jsonb_to_recordset(${JSON.stringify(given)}::jsonb) as given(locale text, name text)
      on conflict (city_id, locale) do nothing
    `);
  }

  /** The names of a city, in ascending order of language; none for a city the base does not hold. */
  async namesOfCity(cityId: string): Promise<readonly LocalizedName[]> {
    const found = await this.database.query<{ locale: string; name: string }>(sql`
      select locale, name from places.city_name where city_id = ${cityId} order by locale
    `);

    return found.rows.map(({ locale, name }) => localizedNameSchema.parse({ locale, name }));
  }

  /**
   * Adds the names of an area, one per language: the part of a city a Route
   * starts in. A language it has a name in keeps that name; an area the base
   * does not hold gets none.
   */
  async addAreaNames(
    tx: Transaction,
    areaId: string,
    names: readonly LocalizedName[],
  ): Promise<void> {
    const given = localizedNamesSchema.parse(names);
    if (given.length === 0) return;

    await tx.query(sql`
      insert into places.area_name (area_id, locale, name)
      select ${areaId}::text, given.locale, given.name
        from jsonb_to_recordset(${JSON.stringify(given)}::jsonb) as given(locale text, name text)
       where exists (select 1 from places.area held where held.area_id = ${areaId})
      on conflict (area_id, locale) do nothing
    `);
  }

  /** The names of an area, in ascending order of language. */
  async namesOfArea(areaId: string): Promise<readonly LocalizedName[]> {
    const found = await this.database.query<{ locale: string; name: string }>(sql`
      select locale, name from places.area_name where area_id = ${areaId} order by locale
    `);

    return found.rows.map(({ locale, name }) => localizedNameSchema.parse({ locale, name }));
  }

  // ── Kinds ─────────────────────────────────────────────────────────────────

  /** The kinds the base keeps: rows, so that a new kind is data (`PLC-5`). */
  async listKinds(): Promise<readonly PlaceKind[]> {
    const found = await this.database.query<{
      kind_id: string;
      route_role: string;
      default_experience: string;
      excluded_by_default: boolean;
    }>(sql`
      select kind_id, route_role, default_experience, excluded_by_default
        from places.place_kind
       order by kind_id
    `);

    return found.rows.map((row) =>
      placeKindSchema.parse({
        kindId: row.kind_id,
        role: row.route_role,
        defaultExperience: row.default_experience,
        excludedByDefault: row.excluded_by_default,
      }),
    );
  }

  // ── Places ────────────────────────────────────────────────────────────────

  /**
   * Stores a new Place and issues its identifier — once: the number comes
   * from a sequence that only moves forward, so an identifier is never given
   * to a second Place, whatever became of the first (ADR-0030, point 1).
   */
  async createPlace(tx: Transaction, place: NewPlace): Promise<Place> {
    const [key] = await this.createPlaces(tx, [place]);
    const stored = key === undefined ? null : await this.readPlace(tx, key);
    if (stored === null) throw new UnknownPlaceError(key ?? '');
    return stored;
  }

  /**
   * Stores new Places and issues their identifiers, as {@link createPlace}
   * does for one — in a handful of statements however many there are, so
   * that a city of thousands of Places is written in seconds (S1.1-10).
   *
   * The identifiers come from the same sequence and rise in the order the
   * Places are given; the answer holds them in that order. Everything that
   * can be told before writing is told first, and nothing is written then: a
   * kind the base does not keep (`UnknownPlaceKindError`), a parent that is
   * no identifier of ours (`UnknownPlaceError`), a boundary the base would
   * refuse (`PlaceBoundaryRefusedError`, which says which Place).
   */
  async createPlaces(tx: Transaction, places: readonly NewPlace[]): Promise<readonly string[]> {
    if (places.length === 0) return [];
    const drafts = places.map((place) => newPlaceSchema.parse(place));

    const parentKeys = drafts.map((draft) => {
      if (draft.parentTerritoryId === null) return null;
      const parentKey = issuedKeyOf(draft.parentTerritoryId);
      if (parentKey === null) throw new UnknownPlaceError(draft.parentTerritoryId);
      return parentKey;
    });

    const kindIds = [...new Set(drafts.map((draft) => draft.kindId))];
    const kinds = await tx.query<{ kind_id: string }>(sql`
      select kind_id from places.place_kind where kind_id = any(${kindIds}::text[])
    `);
    const known = new Set(kinds.rows.map((row) => row.kind_id));
    const unknownKind = kindIds.find((kindId) => !known.has(kindId));
    if (unknownKind !== undefined) throw new UnknownPlaceKindError(unknownKind);

    await this.refuseInvalidBoundaries(tx, drafts);

    // The identifiers are taken first and handed out in ascending order, so
    // that they rise in the order of the Places whatever order the database
    // evaluates the sequence in.
    const issued = await tx.query<{ place_id: string }>(sql`
      select nextval(pg_get_serial_sequence('places.place', 'place_id'))::text as place_id
        from generate_series(1, ${drafts.length}::integer)
    `);
    const keys = issued.rows.map((row) => row.place_id).sort(byIssuedNumber);

    const rows = drafts.map((draft, index) => ({
      place_id: keys[index],
      region_id: draft.regionId,
      city_id: draft.cityId,
      kind_id: draft.kindId,
      experience: draft.experience ?? null,
      typical_visit_seconds: draft.typicalVisitSeconds,
      status: draft.status,
      parent_territory_id: parentKeys[index],
      manual: draft.manual,
      trigger_radius_meters: draft.triggerRadiusMeters,
      hidden: draft.hidden,
      curator_selected: draft.curatorSelected ?? false,
      tags: draft.tags ?? {},
      longitude: draft.location.longitude,
      latitude: draft.location.latitude,
      boundary: draft.boundary,
    }));
    await tx.query(sql`
      insert into places.place
        (place_id, region_id, city_id, kind_id, experience, typical_visit_seconds, status,
         parent_territory_id, manual, trigger_radius_meters, hidden, curator_selected, tags,
         location, boundary)
      overriding system value
      select given.place_id,
             given.region_id,
             given.city_id,
             kind.kind_id,
             coalesce(given.experience, kind.default_experience),
             given.typical_visit_seconds,
             given.status,
             given.parent_territory_id,
             given.manual,
             given.trigger_radius_meters,
             given.hidden,
             given.curator_selected,
             given.tags,
             ST_SetSRID(ST_MakePoint(given.longitude, given.latitude), 4326),
             ST_GeomFromGeoJSON(given.boundary::text)
        from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
             as given(place_id bigint, region_id text, city_id text, kind_id text,
                      experience text, typical_visit_seconds integer, status text,
                      parent_territory_id bigint, manual boolean, trigger_radius_meters integer,
                      hidden boolean, curator_selected boolean, tags jsonb, longitude float8,
                      latitude float8, boundary jsonb)
        join places.place_kind kind on kind.kind_id = given.kind_id
       order by given.place_id
    `);

    const names = drafts.flatMap((draft, index) =>
      draft.names.map((name) => ({
        place_id: keys[index],
        locale: name.locale,
        name: name.name,
        origin: name.origin,
        is_local: name.local,
      })),
    );
    if (names.length > 0) {
      await tx.query(sql`
        insert into places.place_name (place_id, locale, name, origin, is_local)
        select given.place_id, given.locale, given.name, given.origin, given.is_local
          from jsonb_to_recordset(${JSON.stringify(names)}::jsonb)
               as given(place_id bigint, locale text, name text, origin text, is_local boolean)
      `);
    }

    const rules = drafts.flatMap((draft, index) =>
      draft.accessRules === null
        ? []
        : [
            {
              place_id: keys[index],
              opening_hours: draft.accessRules.openingHours,
              hours_confidence: draft.accessRules.hoursConfidence,
              price_amount_minor: draft.accessRules.price?.amountMinor ?? null,
              price_currency: draft.accessRules.price?.currency ?? null,
              ticket_required: draft.accessRules.ticketRequired,
            },
          ],
    );
    if (rules.length > 0) {
      await tx.query(sql`
        insert into places.place_access_rules
          (place_id, opening_hours, hours_confidence, price_amount_minor, price_currency,
           ticket_required)
        select given.place_id, given.opening_hours, given.hours_confidence,
               given.price_amount_minor, given.price_currency, given.ticket_required
          from jsonb_to_recordset(${JSON.stringify(rules)}::jsonb)
               as given(place_id bigint, opening_hours text, hours_confidence text,
                        price_amount_minor integer, price_currency text, ticket_required boolean)
      `);
    }

    const parking = drafts.flatMap((draft, index) =>
      draft.parking.map((point) => ({
        place_id: keys[index],
        travel_mode: point.travelMode,
        longitude: point.location.longitude,
        latitude: point.location.latitude,
      })),
    );
    if (parking.length > 0) {
      await tx.query(sql`
        insert into places.place_parking (place_id, travel_mode, location)
        select given.place_id,
               given.travel_mode,
               ST_SetSRID(ST_MakePoint(given.longitude, given.latitude), 4326)
          from jsonb_to_recordset(${JSON.stringify(parking)}::jsonb)
               as given(place_id bigint, travel_mode text, longitude float8, latitude float8)
      `);
    }

    const scores = drafts.flatMap((draft, index) =>
      draft.themeScores.map((given) => ({
        place_id: keys[index],
        theme_id: given.themeId,
        score: given.score,
      })),
    );
    if (scores.length > 0) {
      await tx.query(sql`
        insert into places.place_theme_score (place_id, theme_id, score)
        select given.place_id, given.theme_id, given.score
          from jsonb_to_recordset(${JSON.stringify(scores)}::jsonb)
               as given(place_id bigint, theme_id text, score integer)
      `);
    }

    return keys;
  }

  /**
   * Refuses the first boundary the base would refuse — one that crosses
   * itself or is empty — before anything is written, naming its position:
   * the check of the table would abort the unit of work without saying which
   * row it was.
   */
  private async refuseInvalidBoundaries(
    tx: Transaction,
    drafts: readonly NewPlace[],
  ): Promise<void> {
    const boundaries = drafts.flatMap((draft, index) =>
      draft.boundary === null ? [] : [{ position: index, boundary: draft.boundary }],
    );
    if (boundaries.length === 0) return;

    const refused = await tx.query<{ position: number; reason: string }>(sql`
      select given.position, ST_IsValidReason(shape.geometry) as reason
        from jsonb_to_recordset(${JSON.stringify(boundaries)}::jsonb)
             as given(position integer, boundary jsonb)
        cross join lateral (select ST_GeomFromGeoJSON(given.boundary::text) as geometry) as shape
       where not ST_IsValid(shape.geometry) or ST_IsEmpty(shape.geometry)
       order by given.position
       limit 1
    `);
    const [first] = refused.rows;
    if (first !== undefined) throw new PlaceBoundaryRefusedError(first.position, first.reason);
  }

  /**
   * How many Places the base keeps, by region and city. A Place is counted in
   * the region it names itself — a Place outside every city too, with no city
   * — and not again in the regions above that one.
   */
  async countPlaces(): Promise<readonly PlaceCount[]> {
    const found = await this.database.query<{
      region_id: string;
      city_id: string | null;
      places: number;
    }>(sql`
      select region_id, city_id, count(*)::integer as places
        from places.place
       group by region_id, city_id
       order by region_id, city_id nulls first
    `);

    return found.rows.map((row) => ({
      regionId: row.region_id,
      cityId: row.city_id,
      places: row.places,
    }));
  }

  /** The Place with this identifier, or `null`: a text we never issued names nothing. */
  async findPlace(placeId: string, queryable: Queryable = this.database): Promise<Place | null> {
    const key = issuedKeyOf(placeId);

    return key === null ? null : this.readPlace(queryable, key);
  }

  /**
   * Every Place of these regions, in ascending order of identifier, in one
   * query (S1.3-04): what a gathering over a country matches its records to.
   * Each is as {@link findPlace} gives it.
   */
  async placesOfRegions(
    regionIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<readonly Place[]> {
    return this.readPlaces(queryable, { key: null, cityId: null, regionIds });
  }

  /** The Places with these identifiers, in ascending order of identifier; one that is none is left out. */
  async placesWithIds(
    placeIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<readonly Place[]> {
    const keys = placeIds.flatMap((placeId) => {
      const key = issuedKeyOf(placeId);
      return key === null ? [] : [key];
    });
    if (keys.length === 0) return [];
    return this.readPlaces(queryable, { key: null, cityId: null, regionIds: null, keys });
  }

  /**
   * What an identifier of a Place stands for now (ADR-0030, point 2): itself;
   * the Place it was merged into, followed to the end; or `null` when there
   * is no such Place, or it was removed.
   */
  async resolvePlaceId(placeId: string): Promise<string | null> {
    const key = issuedKeyOf(placeId);
    if (key === null) return null;
    const found = await this.database.query<{ place_id: string | null }>(sql`
      with recursive chain (place_id, merged_into_place_id, removed_at, depth) as (
        select place.place_id, place.merged_into_place_id, place.removed_at, 0
          from places.place place
         where place.place_id = ${key}::bigint
        union all
        select next.place_id, next.merged_into_place_id, next.removed_at, chain.depth + 1
          from chain
          join places.place next on next.place_id = chain.merged_into_place_id
         where chain.depth < 64
      )
      select case when removed_at is null then place_id::text end as place_id
        from chain
       where merged_into_place_id is null
    `);
    return found.rows[0]?.place_id ?? null;
  }

  /**
   * Every Place of a city with everything it holds, in ascending order of
   * identifier, in one query (S1.1-10): what the build of a city version
   * reads, where asking Place by Place would cost a statement each. Each is
   * as {@link findPlace} gives it.
   */
  async placesOfCity(cityId: string): Promise<readonly Place[]> {
    return this.readPlaces(this.database, { key: null, cityId, regionIds: null });
  }

  /**
   * The Access Rules that bind every Place of a city — its own and those of
   * each Territory above it — by Place, in one query (S1.1-10): for each
   * Place what `TerritoriesApi.combinedAccessRules` gives for it alone.
   */
  combinedAccessRulesOfCity(cityId: string): Promise<ReadonlyMap<string, CombinedAccessRules>> {
    return combinedAccessRulesOfCity(this.database, cityId);
  }

  /**
   * Stores the name of a Place in one language, in place of the name it had
   * in that language. Any language code is taken (`I18N-3`).
   *
   * The local name is always kept (`I18N-2`): a name stored over it stays the
   * local one. The replaced name's references to change records are cleared —
   * where the new name came from is told by the change record that brings it.
   */
  async putPlaceName(tx: Transaction, placeId: string, name: PlaceName): Promise<void> {
    const given = placeNameSchema.parse(name);
    const key = issuedKeyOf(placeId);
    if (key === null) throw new UnknownPlaceError(placeId);

    const stored = await tx.query(sql`
      insert into places.place_name (place_id, locale, name, origin, is_local)
      select place.place_id, ${given.locale}::text, ${given.name}::text, ${given.origin}::text,
             ${given.local}::boolean
        from places.place place
       where place.place_id = ${key}::bigint
      on conflict (place_id, locale) do update
         set name = excluded.name,
             origin = excluded.origin,
             is_local = places.place_name.is_local or excluded.is_local,
             set_by = null,
             confirmed_by = null
    `);
    if (stored.rowCount === 0) throw new UnknownPlaceError(placeId);
  }

  /**
   * Stores the score of a Place on one theme, in place of the score it had on
   * that theme. Any theme identifier is taken: which themes exist is data
   * (ADR-0015). The replaced score's references to change records are cleared,
   * as a replaced name's are.
   */
  async putPlaceThemeScore(
    tx: Transaction,
    placeId: string,
    themeScore: PlaceThemeScore,
  ): Promise<void> {
    const given = placeThemeScoreSchema.parse(themeScore);
    const key = issuedKeyOf(placeId);
    if (key === null) throw new UnknownPlaceError(placeId);

    const stored = await tx.query(sql`
      insert into places.place_theme_score (place_id, theme_id, score)
      select place.place_id, ${given.themeId}::text, ${given.score}::integer
        from places.place place
       where place.place_id = ${key}::bigint
      on conflict (place_id, theme_id) do update
         set score = excluded.score,
             set_by = null,
             confirmed_by = null
    `);
    if (stored.rowCount === 0) throw new UnknownPlaceError(placeId);
  }

  // ── Entrances ─────────────────────────────────────────────────────────────

  /** Adds an Entrance to a Territory and issues its identifier. */
  async addEntrance(tx: Transaction, territoryId: string, location: GeoPoint): Promise<Entrance> {
    const [added] = await this.addEntrances(tx, [{ territoryId, location }]);
    if (added === undefined) throw new NotATerritoryError(territoryId);
    return added;
  }

  /**
   * Adds Entrances to Territories in one statement and issues their
   * identifiers, rising in the order given; the answer holds them in that
   * order. Nothing is written when one of them leads into a Place that is no
   * Territory (`NotATerritoryError`, naming the first).
   */
  async addEntrances(
    tx: Transaction,
    entrances: readonly NewEntrance[],
  ): Promise<readonly Entrance[]> {
    if (entrances.length === 0) return [];
    const given = entrances.map(({ territoryId, location }) => {
      const key = issuedKeyOf(territoryId);
      if (key === null) throw new NotATerritoryError(territoryId);
      return { territoryId, key, point: geoPointSchema.parse(location) };
    });

    const keys = [...new Set(given.map((one) => one.key))];
    const territories = await tx.query<{ place_id: string }>(sql`
      select place_id::text as place_id
        from places.place
       where place_id = any(${keys}::bigint[])
         and boundary is not null
    `);
    const found = new Set(territories.rows.map((row) => row.place_id));
    const notATerritory = given.find((one) => !found.has(one.key));
    if (notATerritory !== undefined) throw new NotATerritoryError(notATerritory.territoryId);

    // Taken first and handed out in ascending order, as the identifiers of Places are.
    const issued = await tx.query<{ entrance_id: string }>(sql`
      select nextval(pg_get_serial_sequence('places.entrance', 'entrance_id'))::text as entrance_id
        from generate_series(1, ${given.length}::integer)
    `);
    const ids = issued.rows.map((row) => row.entrance_id).sort(byIssuedNumber);

    const rows = given.map((one, index) => ({
      entrance_id: ids[index],
      territory_id: one.key,
      longitude: one.point.longitude,
      latitude: one.point.latitude,
    }));
    const inserted = await tx.query<EntranceRow>(sql`
      insert into places.entrance (entrance_id, territory_id, location)
      overriding system value
      select given.entrance_id,
             given.territory_id,
             ST_SetSRID(ST_MakePoint(given.longitude, given.latitude), 4326)
        from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
             as given(entrance_id bigint, territory_id bigint, longitude float8, latitude float8)
       order by given.entrance_id
      returning entrance_id, territory_id, ST_X(location) as longitude, ST_Y(location) as latitude
    `);

    return [...inserted.rows]
      .sort((a, b) => byIssuedNumber(a.entrance_id, b.entrance_id))
      .map(entranceOf);
  }

  /**
   * The Entrances of the Territories among these Places, by Place, each in the
   * order they were added; a Place without one is not in the answer.
   */
  async entrancesOfPlaces(
    placeIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<ReadonlyMap<string, readonly Entrance[]>> {
    const keys = placeIds.flatMap((placeId) => {
      const key = issuedKeyOf(placeId);
      return key === null ? [] : [key];
    });
    const found = await queryable.query<EntranceRow>(sql`
      select entrance_id, territory_id, ST_X(location) as longitude, ST_Y(location) as latitude
        from places.entrance
       where territory_id = any(${keys}::bigint[])
       order by territory_id, entrance_id
    `);
    const byPlace = new Map<string, Entrance[]>();
    for (const row of found.rows) {
      const entrance = entranceOf(row);
      byPlace.set(entrance.territoryId, [...(byPlace.get(entrance.territoryId) ?? []), entrance]);
    }
    return byPlace;
  }

  /** The Entrances of a Territory, in the order they were added. */
  async listEntrances(
    territoryId: string,
    queryable: Queryable = this.database,
  ): Promise<readonly Entrance[]> {
    const key = issuedKeyOf(territoryId);
    if (key === null) return [];

    const found = await queryable.query<EntranceRow>(sql`
      select entrance_id, territory_id, ST_X(location) as longitude, ST_Y(location) as latitude
        from places.entrance
       where territory_id = ${key}::bigint
       order by entrance_id
    `);

    return found.rows.map(entranceOf);
  }

  // ── Provenance ────────────────────────────────────────────────────────────

  /**
   * Which change record set and which last confirmed each attribute of a
   * Place (`PLC-1`; ADR-0031, point 4), or `null` when there is no such Place.
   */
  async referencesOfPlace(
    placeId: string,
    queryable: Queryable = this.database,
  ): Promise<PlaceReferences | null> {
    const key = issuedKeyOf(placeId);
    if (key === null) return null;

    const found = await queryable.query<{
      attributes: PlaceReferences['attributes'];
      access_rules: PlaceReferences['accessRules'];
      names: PlaceReferences['names'];
      parking: PlaceReferences['parking'];
      theme_scores: PlaceReferences['themeScores'];
    }>(sql`
      select jsonb_build_object(
               'kindId', jsonb_build_object(
                 'setBy', place.kind_set_by::text,
                 'confirmedBy', place.kind_confirmed_by::text),
               'experience', jsonb_build_object(
                 'setBy', place.experience_set_by::text,
                 'confirmedBy', place.experience_confirmed_by::text),
               'typicalVisitSeconds', jsonb_build_object(
                 'setBy', place.typical_visit_set_by::text,
                 'confirmedBy', place.typical_visit_confirmed_by::text),
               'status', jsonb_build_object(
                 'setBy', place.status_set_by::text,
                 'confirmedBy', place.status_confirmed_by::text),
               'parentTerritoryId', jsonb_build_object(
                 'setBy', place.parent_territory_set_by::text,
                 'confirmedBy', place.parent_territory_confirmed_by::text),
               'manual', jsonb_build_object(
                 'setBy', place.manual_set_by::text,
                 'confirmedBy', place.manual_confirmed_by::text),
               'triggerRadiusMeters', jsonb_build_object(
                 'setBy', place.trigger_radius_set_by::text,
                 'confirmedBy', place.trigger_radius_confirmed_by::text),
               'hidden', jsonb_build_object(
                 'setBy', place.hidden_set_by::text,
                 'confirmedBy', place.hidden_confirmed_by::text),
               'curatorSelected', jsonb_build_object(
                 'setBy', place.curator_selected_set_by::text,
                 'confirmedBy', place.curator_selected_confirmed_by::text),
               'location', jsonb_build_object(
                 'setBy', place.location_set_by::text,
                 'confirmedBy', place.location_confirmed_by::text),
               'boundary', jsonb_build_object(
                 'setBy', place.boundary_set_by::text,
                 'confirmedBy', place.boundary_confirmed_by::text),
               'tags', jsonb_build_object(
                 'setBy', place.tags_set_by::text,
                 'confirmedBy', place.tags_confirmed_by::text),
               'keyPlace', jsonb_build_object(
                 'setBy', place.key_place_set_by::text,
                 'confirmedBy', place.key_place_confirmed_by::text),
               'entrances', (select jsonb_build_object(
                                'setBy', max(gate.set_by)::text,
                                'confirmedBy', max(gate.confirmed_by)::text)
                               from places.entrance gate
                              where gate.territory_id = place.place_id)
             ) as attributes,
             (select jsonb_build_object(
                       'openingHours', jsonb_build_object(
                         'setBy', rules.opening_hours_set_by::text,
                         'confirmedBy', rules.opening_hours_confirmed_by::text),
                       'price', jsonb_build_object(
                         'setBy', rules.price_set_by::text,
                         'confirmedBy', rules.price_confirmed_by::text),
                       'ticketRequired', jsonb_build_object(
                         'setBy', rules.ticket_required_set_by::text,
                         'confirmedBy', rules.ticket_required_confirmed_by::text))
                from places.place_access_rules rules
               where rules.place_id = place.place_id) as access_rules,
             (select coalesce(
                       jsonb_object_agg(
                         named.locale,
                         jsonb_build_object(
                           'setBy', named.set_by::text,
                           'confirmedBy', named.confirmed_by::text)),
                       '{}'::jsonb)
                from places.place_name named
               where named.place_id = place.place_id) as names,
             (select coalesce(
                       jsonb_object_agg(
                         parked.travel_mode,
                         jsonb_build_object(
                           'setBy', parked.set_by::text,
                           'confirmedBy', parked.confirmed_by::text)),
                       '{}'::jsonb)
                from places.place_parking parked
               where parked.place_id = place.place_id) as parking,
             (select coalesce(
                       jsonb_object_agg(
                         scored.theme_id,
                         jsonb_build_object(
                           'setBy', scored.set_by::text,
                           'confirmedBy', scored.confirmed_by::text)),
                       '{}'::jsonb)
                from places.place_theme_score scored
               where scored.place_id = place.place_id) as theme_scores
        from places.place place
       where place.place_id = ${key}::bigint
    `);
    const [row] = found.rows;
    if (row === undefined) return null;

    return {
      attributes: row.attributes,
      accessRules: row.access_rules,
      names: row.names,
      parking: row.parking,
      themeScores: row.theme_scores,
    };
  }

  /** One Place with everything it holds, as {@link readPlaces} reads it. */
  private async readPlace(queryable: Queryable, key: string): Promise<Place | null> {
    const [place] = await this.readPlaces(queryable, { key, cityId: null, regionIds: null });
    return place ?? null;
  }

  /**
   * The Places of one identifier or of one city, with everything they hold,
   * in ascending order of identifier. The local name comes first, then names
   * by language; theme scores are in the order of their identifiers.
   */
  private async readPlaces(
    queryable: Queryable,
    which:
      | { readonly key: string; readonly cityId: null; readonly regionIds: null }
      | { readonly key: null; readonly cityId: string; readonly regionIds: null }
      | { readonly key: null; readonly cityId: null; readonly regionIds: readonly string[] }
      | {
          readonly key: null;
          readonly cityId: null;
          readonly regionIds: null;
          readonly keys: readonly string[];
        },
  ): Promise<Place[]> {
    const keys = 'keys' in which ? [...which.keys] : null;
    const found = await queryable.query<PlaceRow>(sql`
      select place.place_id,
             place.region_id,
             place.city_id,
             place.kind_id,
             place.experience,
             place.status,
             place.typical_visit_seconds,
             place.parent_territory_id,
             place.manual,
             place.trigger_radius_meters,
             place.hidden,
             place.curator_selected,
             place.tags,
             (select coalesce(
                       jsonb_agg(
                         jsonb_build_object('themeId', scored.theme_id, 'score', scored.score)
                         order by scored.theme_id),
                       '[]'::jsonb)
                from places.place_theme_score scored
               where scored.place_id = place.place_id) as theme_scores,
             ST_X(place.location) as longitude,
             ST_Y(place.location) as latitude,
             ST_AsGeoJSON(place.boundary, 15)::jsonb as boundary,
             (select coalesce(
                       jsonb_agg(
                         jsonb_build_object(
                           'locale', named.locale,
                           'name', named.name,
                           'origin', named.origin,
                           'local', named.is_local)
                         order by named.is_local desc, named.locale),
                       '[]'::jsonb)
                from places.place_name named
               where named.place_id = place.place_id) as names,
             (select jsonb_build_object(
                       'openingHours', rules.opening_hours,
                       'hoursConfidence', rules.hours_confidence,
                       'price', case
                         when rules.price_amount_minor is null then null
                         else jsonb_build_object(
                           'amountMinor', rules.price_amount_minor,
                           'currency', rules.price_currency)
                       end,
                       'ticketRequired', rules.ticket_required)
                from places.place_access_rules rules
               where rules.place_id = place.place_id) as access_rules,
             (select coalesce(
                       jsonb_agg(
                         jsonb_build_object(
                           'travelMode', parked.travel_mode,
                           'location', jsonb_build_object(
                             'latitude', ST_Y(parked.location),
                             'longitude', ST_X(parked.location)))
                         order by parked.travel_mode),
                       '[]'::jsonb)
                from places.place_parking parked
               where parked.place_id = place.place_id) as parking
        from places.place place
       where (${which.key}::bigint is null or place.place_id = ${which.key}::bigint)
         and (${which.cityId}::text is null or place.city_id = ${which.cityId}::text)
         and (${which.regionIds === null ? null : [...which.regionIds]}::text[] is null
              or place.region_id = any(${which.regionIds === null ? null : [...which.regionIds]}::text[]))
         and (${keys}::bigint[] is null or place.place_id = any(${keys}::bigint[]))
         -- A Place merged into another or removed is no Place of a city or a
         -- region any more; asked for by its identifier, it is still read.
         and (${which.key}::bigint is not null or ${keys}::bigint[] is not null
              or (place.merged_into_place_id is null and place.removed_at is null))
       order by place.place_id
    `);

    return found.rows.map((row) => placeOf(row));
  }
}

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

  /** Adds a region. The region above it, if it names one, is in the base already. */
  async addRegion(tx: Transaction, region: Region): Promise<void> {
    const row = regionSchema.parse(region);

    await tx.query(sql`
      insert into places.region (region_id, parent_region_id)
      values (${row.regionId}, ${row.parentRegionId})
    `);
  }

  async listRegions(): Promise<readonly Region[]> {
    const found = await this.database.query<{ region_id: string; parent_region_id: string | null }>(
      sql`select region_id, parent_region_id from places.region order by region_id`,
    );

    return found.rows.map((row) =>
      regionSchema.parse({ regionId: row.region_id, parentRegionId: row.parent_region_id }),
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
    const draft = newPlaceSchema.parse(place);
    const parentKey =
      draft.parentTerritoryId === null ? null : issuedKeyOf(draft.parentTerritoryId);
    if (draft.parentTerritoryId !== null && parentKey === null) {
      throw new UnknownPlaceError(draft.parentTerritoryId);
    }

    const inserted = await tx.query<{ place_id: string }>(sql`
      insert into places.place
        (region_id, city_id, kind_id, experience, typical_visit_seconds, status,
         parent_territory_id, manual, trigger_radius_meters, hidden, curator_selected, tags,
         location, boundary)
      select ${draft.regionId}::text,
             ${draft.cityId}::text,
             kind.kind_id,
             coalesce(${draft.experience ?? null}::text, kind.default_experience),
             ${draft.typicalVisitSeconds}::integer,
             ${draft.status}::text,
             ${parentKey}::bigint,
             ${draft.manual}::boolean,
             ${draft.triggerRadiusMeters}::integer,
             ${draft.hidden}::boolean,
             coalesce(${draft.curatorSelected ?? null}::boolean, false),
             ${JSON.stringify(draft.tags ?? {})}::jsonb,
             ST_SetSRID(ST_MakePoint(${draft.location.longitude}::float8, ${draft.location.latitude}::float8), 4326),
             ST_GeomFromGeoJSON(${draft.boundary === null ? null : JSON.stringify(draft.boundary)}::text)
        from places.place_kind kind
       where kind.kind_id = ${draft.kindId}::text
      returning place_id
    `);
    const key = inserted.rows[0]?.place_id;
    if (key === undefined) throw new UnknownPlaceKindError(draft.kindId);

    if (draft.names.length > 0) {
      const names = draft.names.map((name) => ({
        locale: name.locale,
        name: name.name,
        origin: name.origin,
        is_local: name.local,
      }));
      await tx.query(sql`
        insert into places.place_name (place_id, locale, name, origin, is_local)
        select ${key}::bigint, given.locale, given.name, given.origin, given.is_local
          from jsonb_to_recordset(${JSON.stringify(names)}::jsonb)
               as given(locale text, name text, origin text, is_local boolean)
      `);
    }

    if (draft.accessRules !== null) {
      const rules = draft.accessRules;
      await tx.query(sql`
        insert into places.place_access_rules
          (place_id, opening_hours, hours_confidence, price_amount_minor, price_currency,
           ticket_required)
        values (
          ${key},
          ${rules.openingHours},
          ${rules.hoursConfidence},
          ${rules.price?.amountMinor ?? null},
          ${rules.price?.currency ?? null},
          ${rules.ticketRequired}
        )
      `);
    }

    if (draft.parking.length > 0) {
      const parking = draft.parking.map((point) => ({
        travel_mode: point.travelMode,
        longitude: point.location.longitude,
        latitude: point.location.latitude,
      }));
      await tx.query(sql`
        insert into places.place_parking (place_id, travel_mode, location)
        select ${key}::bigint,
               given.travel_mode,
               ST_SetSRID(ST_MakePoint(given.longitude, given.latitude), 4326)
          from jsonb_to_recordset(${JSON.stringify(parking)}::jsonb)
               as given(travel_mode text, longitude float8, latitude float8)
      `);
    }

    if (draft.themeScores.length > 0) {
      const scores = draft.themeScores.map((given) => ({
        theme_id: given.themeId,
        score: given.score,
      }));
      await tx.query(sql`
        insert into places.place_theme_score (place_id, theme_id, score)
        select ${key}::bigint, given.theme_id, given.score
          from jsonb_to_recordset(${JSON.stringify(scores)}::jsonb)
               as given(theme_id text, score integer)
      `);
    }

    const stored = await this.readPlace(tx, key);
    if (stored === null) throw new UnknownPlaceError(key);
    return stored;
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
  async findPlace(placeId: string): Promise<Place | null> {
    const key = issuedKeyOf(placeId);

    return key === null ? null : this.readPlace(this.database, key);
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
    const point = geoPointSchema.parse(location);
    const key = issuedKeyOf(territoryId);
    if (key === null) throw new NotATerritoryError(territoryId);

    const inserted = await tx.query<EntranceRow>(sql`
      insert into places.entrance (territory_id, location)
      select place.place_id,
             ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)
        from places.place place
       where place.place_id = ${key}::bigint
         and place.boundary is not null
      returning entrance_id, territory_id, ST_X(location) as longitude, ST_Y(location) as latitude
    `);
    const [row] = inserted.rows;
    if (row === undefined) throw new NotATerritoryError(territoryId);

    return entranceOf(row);
  }

  /** The Entrances of a Territory, in the order they were added. */
  async listEntrances(territoryId: string): Promise<readonly Entrance[]> {
    const key = issuedKeyOf(territoryId);
    if (key === null) return [];

    const found = await this.database.query<EntranceRow>(sql`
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
  async referencesOfPlace(placeId: string): Promise<PlaceReferences | null> {
    const key = issuedKeyOf(placeId);
    if (key === null) return null;

    const found = await this.database.query<{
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
                 'confirmedBy', place.boundary_confirmed_by::text)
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

  /**
   * One Place with everything it holds. The local name comes first, then
   * names by language; theme scores are in the order of their identifiers.
   */
  private async readPlace(queryable: Queryable, key: string): Promise<Place | null> {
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
       where place.place_id = ${key}::bigint
    `);
    const [row] = found.rows;
    if (row === undefined) return null;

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
}

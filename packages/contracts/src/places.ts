/**
 * The base of Places as the `places` module offers it and clients read it
 * (specification §3.2; ADR-0030, ADR-0031).
 *
 * Three rules hold for everything here:
 *
 * - a city, a region and a kind of Place are data (`PLC-8`, `NFR-21`): an
 *   identifier is an open string, and no city or country is named in code;
 * - a language is an open code (`NFR-26`, `I18N-3`): names are a list with a
 *   code each, never a field per language;
 * - a Travel Mode is one of three values wherever a field depends on it
 *   (`NFR-37`), although only `foot` is offered before S4.
 *
 * These shapes may hold coordinates. The planning problem of `planning.ts`
 * may not: a Place reaches the planner as a candidate, by its identifier.
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import { SCORE_SCALE } from './planning-rules.ts';
import {
  placeExperienceSchema,
  placeStatusSchema,
  travelModeSchema,
  type PlaceExperience,
} from './planning.ts';

const identifierSchema = z.string().min(1).max(128);

// ── Geometry ────────────────────────────────────────────────────────────────

/** A point on the ground, in degrees (WGS 84). */
export const geoPointSchema = z
  .strictObject({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  })
  .readonly();
export type GeoPoint = z.infer<typeof geoPointSchema>;

/** A position as GeoJSON writes it: longitude first, then latitude. */
const geoJsonPositionSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

/**
 * A boundary — of a Territory, a city, an area — as a GeoJSON `MultiPolygon`:
 * polygons, each a list of rings, each ring a closed list of positions with
 * the longitude first. One polygon with one ring is the common case; a city
 * with an exclave has two polygons.
 */
export const boundarySchema = z
  .strictObject({
    type: z.literal('MultiPolygon'),
    coordinates: z.array(z.array(z.array(geoJsonPositionSchema).min(4)).min(1)).min(1),
  })
  .readonly();
export type Boundary = z.infer<typeof boundarySchema>;

// ── Regions, cities, areas ──────────────────────────────────────────────────

/**
 * The name of a city or of an area in one language (`PLC-8`, `NFR-26`): what a
 * person reads where a request names the city, or the part of it a Route
 * starts in. A language is any BCP 47 code, and which languages a city has is
 * data.
 */
export const localizedNameSchema = z
  .strictObject({ locale: localeCodeSchema, name: z.string().min(1).max(256) })
  .readonly();
export type LocalizedName = z.infer<typeof localizedNameSchema>;

/** At most one name per language, in any order. */
export const localizedNamesSchema = z
  .array(localizedNameSchema)
  .refine(
    (names) => new Set(names.map((one) => one.locale)).size === names.length,
    'A language has one name.',
  )
  .readonly();

/**
 * A region: a country, or a part of one. A country is a region without a
 * parent, so the tree can be as deep as the data needs. Its names per
 * language are kept as those of cities and areas are (S1.3-08, closing the
 * proposal of S1.1-01): from the boundary relation of the map, else in the
 * country's official romanisation; a region loaded before has none until its
 * data gives them.
 */
export const regionSchema = z
  .strictObject({
    regionId: identifierSchema,
    parentRegionId: identifierSchema.nullable(),
    names: localizedNamesSchema.optional(),
  })
  .readonly();
export type Region = z.infer<typeof regionSchema>;

/** A city, with everything about it that code would otherwise assume (ADR-0029, point 1). */
export const citySchema = z
  .strictObject({
    cityId: identifierSchema,
    regionId: identifierSchema,
    boundary: boundarySchema,
    /** An IANA time zone name; opening hours are evaluated in it. */
    timeZone: z.string().min(1).max(64),
    /** The calendar of public holidays and moved working days that the city follows. */
    holidayCalendarId: identifierSchema,
    /**
     * How far beyond the boundary the pedestrian graph is cut, so that every
     * part of the city stays connected (ADR-0009, point 10).
     */
    graphMarginMeters: z.int().min(0),
    /** The languages the city's Places are named in, the local one first. */
    languages: z.array(localeCodeSchema).min(1),
  })
  .readonly();
export type City = z.infer<typeof citySchema>;

/**
 * An area: a part of a region where the work that costs a person's time is
 * opened (ADR-0030, point 15). It usually lies inside a city and need not:
 * out-of-city areas are part of the model from S1 (`NFR-37`).
 */
export const areaSchema = z
  .strictObject({
    areaId: identifierSchema,
    regionId: identifierSchema,
    /** The city the area belongs to, or `null` for an area outside any city. */
    cityId: identifierSchema.nullable(),
    boundary: boundarySchema,
    openedToCurator: z.boolean(),
  })
  .readonly();
export type Area = z.infer<typeof areaSchema>;

// ── Kinds ───────────────────────────────────────────────────────────────────

/**
 * What a Place of a kind may be in a Route (specification §3.2; ADR-0031,
 * point 22): a stop; the start or the finish only; or shown near a Route
 * without being part of it.
 */
export const placeKindRoles = ['stop', 'start-or-finish', 'near-route'] as const;
export const placeKindRoleSchema = z.enum(placeKindRoles);
export type PlaceKindRole = z.infer<typeof placeKindRoleSchema>;

/** A kind of Place. Kinds are data: a new one is a new row, not a new type. */
export const placeKindSchema = z
  .strictObject({
    kindId: identifierSchema,
    role: placeKindRoleSchema,
    /** Seen from outside or visited inside unless a Curator says otherwise (ADR-0029, point 8). */
    defaultExperience: placeExperienceSchema,
    /** Left out of Routes unless the person asks for the kind (`PLC-5`). */
    excludedByDefault: z.boolean(),
  })
  .readonly();
export type PlaceKind = z.infer<typeof placeKindSchema>;

const kind = (
  kindId: string,
  role: PlaceKindRole,
  defaultExperience: PlaceExperience,
  excludedByDefault = false,
): PlaceKind => ({ kindId, role, defaultExperience, excludedByDefault });

/**
 * The kinds the base keeps today, as data. A Venue is a stop only once a
 * Curator has selected it (`PLC-6`); that is a property of the Place, not of
 * its kind.
 */
export const placeKinds: readonly PlaceKind[] = [
  kind('sight', 'stop', 'outside'),
  kind('nature', 'stop', 'outside'),
  kind('venue', 'stop', 'inside'),
  kind('market', 'stop', 'inside'),
  kind('memorial-plaque', 'stop', 'outside', true),
  kind('lodging', 'start-or-finish', 'inside'),
  kind('entertainment', 'stop', 'inside'),
  kind('entertainment-by-session', 'near-route', 'inside'),
];

// ── Names ───────────────────────────────────────────────────────────────────

/** How a name was obtained (ADR-0030, point 4). */
export const placeNameOrigins = ['source', 'transliterated', 'generated', 'curator'] as const;
export const placeNameOriginSchema = z.enum(placeNameOrigins);
export type PlaceNameOrigin = z.infer<typeof placeNameOriginSchema>;

/** The name of a Place in one language. */
export const placeNameSchema = z
  .strictObject({
    locale: localeCodeSchema,
    name: z.string().min(1).max(512),
    origin: placeNameOriginSchema,
    /** The name as it is written where the Place stands; it is always kept. */
    local: z.boolean(),
  })
  .readonly();
export type PlaceName = z.infer<typeof placeNameSchema>;

// ── Access Rules ────────────────────────────────────────────────────────────

/** Known hours are a hard constraint; unknown ones raise a warning (`PLC-4`). */
export const hoursConfidences = ['known', 'unknown'] as const;
export const hoursConfidenceSchema = z.enum(hoursConfidences);
export type HoursConfidence = z.infer<typeof hoursConfidenceSchema>;

/** A price in the smallest unit of its currency, so that prices add up exactly down a tree. */
export const priceSchema = z
  .strictObject({
    amountMinor: z.int().min(0),
    /** An ISO 4217 code. */
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .readonly();
export type Price = z.infer<typeof priceSchema>;

/**
 * The Access Rules of one Place or Territory, as stored: its own, before
 * those of the Territories above it are combined with them (`PLC-3`).
 */
export const accessRulesSchema = z
  .strictObject({
    /** Opening hours as the source writes them, or `null` when it has none. */
    openingHours: z.string().min(1).max(2048).nullable(),
    hoursConfidence: hoursConfidenceSchema,
    /** `null` when the price is not known; a known free entry is an amount of zero. */
    price: priceSchema.nullable(),
    /** `null` when it is not known whether a ticket is needed. */
    ticketRequired: z.boolean().nullable(),
  })
  .refine((rules) => rules.openingHours !== null || rules.hoursConfidence === 'unknown', {
    path: ['hoursConfidence'],
    error: 'Hours that are not written down cannot be known.',
  })
  .readonly();
export type AccessRules = z.infer<typeof accessRulesSchema>;

/** A way into a Territory. */
export const entranceSchema = z
  .strictObject({
    entranceId: identifierSchema,
    territoryId: identifierSchema,
    location: geoPointSchema,
  })
  .readonly();
export type Entrance = z.infer<typeof entranceSchema>;

// ── The Place ───────────────────────────────────────────────────────────────

/** Where a vehicle of a Travel Mode is left (`PLC-9`): stored from S1, used from S4. */
export const parkingPointSchema = z
  .strictObject({
    travelMode: travelModeSchema,
    location: geoPointSchema,
  })
  .readonly();
export type ParkingPoint = z.infer<typeof parkingPointSchema>;

/** How well a Place fits a theme, in fixed point: `SCORE_SCALE` stands for 1. */
export const placeThemeScoreSchema = z
  .strictObject({
    themeId: identifierSchema,
    score: z.int().min(0).max(SCORE_SCALE),
  })
  .readonly();
export type PlaceThemeScore = z.infer<typeof placeThemeScoreSchema>;

/**
 * A Place with the attributes of specification §3.2. Which change set and
 * last confirmed each attribute (`PLC-1`) is kept beside it by the module and
 * joins this shape with the change records of S1.3-02.
 */
export const placeSchema = z
  .strictObject({
    /** Issued once by us and never reused (ADR-0030, point 1). */
    placeId: identifierSchema,
    /**
     * The region the Place lies in. Every Place has one: the base is gathered
     * for a whole country (ADR-0030, point 14), city or no city.
     */
    regionId: identifierSchema,
    /** The city the Place belongs to, or `null` outside every city. */
    cityId: identifierSchema.nullable(),
    kindId: identifierSchema,
    experience: placeExperienceSchema,
    status: placeStatusSchema,
    /** Time a visit usually takes at normal pace. */
    typicalVisitSeconds: z.int().min(0),
    /** The smallest Territory that contains the Place, if any. */
    parentTerritoryId: identifierSchema.nullable(),
    /** The Story is offered by a prompt and never starts by itself (`OUT-3`). */
    manual: z.boolean(),
    /** A Curator's radius for the arrival trigger; `null` leaves it to the rules. */
    triggerRadiusMeters: z.int().min(1).nullable(),
    /** Kept in the base and shown to nobody. */
    hidden: z.boolean(),
    /**
     * A Curator has selected the Place for Routes. It decides for a Venue,
     * which is a stop only once selected (`PLC-6`); other kinds need none.
     */
    curatorSelected: z.boolean(),
    /**
     * The themes of the Place: a fixed-point score per theme (ADR-0015, point
     * 1), set by Preparation or by a Curator. A theme that is absent has no
     * score yet — the city version then falls back on the kind.
     */
    themeScores: z
      .array(placeThemeScoreSchema)
      .refine(
        (scores) => new Set(scores.map((score) => score.themeId)).size === scores.length,
        'A theme is scored once per Place.',
      ),
    /**
     * The tags of the Place as its source writes them, key and value; empty
     * when it has none. They are what a source said, not what the base
     * decided: the kind and the other attributes are. The fallback theme
     * scores of a city version read them beside the kind (ADR-0015, point 1).
     */
    tags: z.record(z.string().min(1).max(255), z.string().max(1024)),
    /** Where the Place is: for a Territory, a point inside its boundary. */
    location: geoPointSchema,
    /** The boundary, when the Place is a Territory. */
    boundary: boundarySchema.nullable(),
    names: z
      .array(placeNameSchema)
      .refine(
        (names) => new Set(names.map((name) => name.locale)).size === names.length,
        'A Place has one name per language.',
      ),
    accessRules: accessRulesSchema.nullable(),
    parking: z
      .array(parkingPointSchema)
      .refine(
        (points) => new Set(points.map((point) => point.travelMode)).size === points.length,
        'A Place has one parking point per Travel Mode.',
      ),
  })
  .readonly();
export type Place = z.infer<typeof placeSchema>;

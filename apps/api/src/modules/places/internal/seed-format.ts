import {
  accessRulesSchema,
  areaSchema,
  citySchema,
  geoPointSchema,
  localizedNamesSchema,
  parkingPointSchema,
  placeNameSchema,
  placeSchema,
  placeThemeScoreSchema,
  regionSchema,
} from '@promenade/contracts';
import { z } from 'zod';

/**
 * The files of a seed: a town written as data, loaded straight into the base
 * of Places with no Source in between (S1.1-02). One JSON file per table, in
 * one folder:
 *
 * | File                     | Holds                                            |
 * | ------------------------ | ------------------------------------------------ |
 * | `regions.json`           | the regions, a parent before its children        |
 * | `holiday-calendars.json` | the calendars of the cities, each with its days  |
 * | `cities.json`            | exactly one city                                 |
 * | `areas.json`             | the areas of the city, and any outside it        |
 * | `places.json`            | the Places and Territories                       |
 * | `entrances.json`         | the Entrances of the Territories                 |
 *
 * A Place has no identifier before the base issues one, so the seed names
 * each by a `key` of its own, and an Entrance names its Territory by that key.
 * A seed states no parent: which Territory contains which Place is computed
 * from the boundaries, as it is for every other source of Places.
 *
 * A seed is data: a town that is invented names nothing real, and its
 * coordinates lie where no city does.
 */
const keySchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a key is lower-case words joined by hyphens')
  .max(64);

export const seedRegionsSchema = z.array(regionSchema).min(1);

export const seedHolidayCalendarsSchema = z.array(
  z.strictObject({
    holidayCalendarId: z.string().min(1).max(128),
    days: z.array(
      z.strictObject({
        day: z.iso.date(),
        kind: z.enum(['holiday', 'working-day']),
      }),
    ),
  }),
);

/** A city of a seed, with its names in the languages it has (S1.1-10). */
export const seedCitySchema = z.strictObject({
  ...citySchema.unwrap().shape,
  names: localizedNamesSchema.default([]),
});
export type SeedCity = z.infer<typeof seedCitySchema>;

export const seedCitiesSchema = z.array(seedCitySchema).length(1);

/** An area of a seed, with its names (S1.1-10). */
export const seedAreaSchema = z.strictObject({
  ...areaSchema.unwrap().shape,
  names: localizedNamesSchema.default([]),
});
export type SeedArea = z.infer<typeof seedAreaSchema>;

export const seedAreasSchema = z.array(seedAreaSchema);

const place = placeSchema.unwrap().shape;

export const seedPlaceSchema = z.strictObject({
  key: keySchema,
  kindId: place.kindId,
  /** Left out, the Place is experienced as its kind says. */
  experience: place.experience.optional(),
  status: place.status,
  typicalVisitSeconds: place.typicalVisitSeconds,
  manual: place.manual,
  triggerRadiusMeters: place.triggerRadiusMeters,
  hidden: place.hidden,
  curatorSelected: place.curatorSelected,
  tags: place.tags,
  themeScores: z.array(placeThemeScoreSchema),
  location: geoPointSchema,
  /** The boundary, when the Place is a Territory. */
  boundary: place.boundary,
  names: z.array(placeNameSchema).min(1),
  accessRules: accessRulesSchema.nullable(),
  parking: z.array(parkingPointSchema),
});
export type SeedPlace = z.infer<typeof seedPlaceSchema>;

export const seedPlacesSchema = z
  .array(seedPlaceSchema)
  .refine(
    (places) => new Set(places.map((one) => one.key)).size === places.length,
    'A key names one Place.',
  );

export const seedEntrancesSchema = z.array(
  z.strictObject({
    /** The key of the Territory the Entrance leads into. */
    territory: keySchema,
    location: geoPointSchema,
  }),
);

/** The name of each file of a seed, and the schema of what it holds. */
export const seedFiles = {
  'regions.json': seedRegionsSchema,
  'holiday-calendars.json': seedHolidayCalendarsSchema,
  'cities.json': seedCitiesSchema,
  'areas.json': seedAreasSchema,
  'places.json': seedPlacesSchema,
  'entrances.json': seedEntrancesSchema,
} as const;

/**
 * A whole seed as one JSON document: each member holds what the file of the
 * same name holds. The job `city-from-extract` writes a seed so and keeps it
 * in the private bucket under its hash (S1.1-10); `seedOfContent` reads it.
 */
export type SeedDocument = {
  readonly [Name in keyof typeof seedFiles]: z.input<(typeof seedFiles)[Name]>;
};

/** A whole seed, read and checked. */
export interface Seed {
  readonly regions: z.infer<typeof seedRegionsSchema>;
  readonly holidayCalendars: z.infer<typeof seedHolidayCalendarsSchema>;
  readonly cities: z.infer<typeof seedCitiesSchema>;
  readonly areas: z.infer<typeof seedAreasSchema>;
  readonly places: z.infer<typeof seedPlacesSchema>;
  readonly entrances: z.infer<typeof seedEntrancesSchema>;
}

import {
  licenceClassSchema,
  localeCodeSchema,
  localizedNamesSchema,
  regionSchema,
} from '@promenade/contracts';
import { z } from 'zod';

import { seedHolidayCalendarsSchema } from '../seed-format.ts';

/**
 * The configuration of a city that is built from the map extract of its
 * country (S1.1-10): everything about the city that is not in the extract,
 * written as data in `apps/api/data/cities/<city>.json` and read by the job
 * `city-from-extract`. The code knows no city; a new city is a new file
 * (`PLC-8`, `NFR-21`).
 *
 * The extract gives the boundary of the city, its areas, its Places with
 * their names and hours, and its streets. This file says which of its objects
 * are the city's, and adds what the map does not hold: the region, the time
 * zone, the calendar of public holidays and moved working days, the languages,
 * the currency of free entry, and which build of the map and which extract the
 * city is made from.
 */

const identifierSchema = z.string().min(1).max(128);
/** A Source: lower-case words joined by hyphens, as an object prefix takes it. */
const sourceIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a Source is lower-case words joined by hyphens')
  .max(64);

/** A document a value is taken from, cited where the value is written. */
const citationSchema = z.strictObject({
  title: z.string().min(1).max(512),
  address: z.url(),
});

/** The extract of the country the city is read from, pinned by its date. */
const extractSchema = z.strictObject({
  sourceId: sourceIdSchema,
  /** The file. A dated file, so that the same configuration reads the same extract. */
  address: z.url(),
  /** Where the Source publishes the MD5 checksum of the file, which is compared before anything is downloaded. */
  checksumAddress: z.url().optional(),
  /** The day the extract is of, `YYYY-MM-DD`. */
  upstreamDate: z.iso.date(),
  /** Roughly how large the file is, for the documentation of the command; checked by nobody. */
  approximateSizeBytes: z.int().min(0).optional(),
  licence: licenceClassSchema.default('open'),
});

/** The build of the world map the city's map is cut from, read where it is by range requests. */
const mapSchema = z.strictObject({
  sourceId: sourceIdSchema,
  address: z.url(),
  /** The day of the build its address names, `YYYY-MM-DD`. */
  upstreamDate: z.iso.date(),
  licence: licenceClassSchema.default('open'),
});

export const cityFileSchema = z.strictObject({
  /** What the file is, for a person who opens it. */
  about: z.string().optional(),
  cityId: identifierSchema,
  /** The regions down to the city's, a parent before its children (`regions.json` of a seed). */
  regions: z.array(regionSchema).min(1),
  regionId: identifierSchema,
  /** The relation of the map that is the boundary of the city. */
  boundaryRelation: z.int().min(1),
  /**
   * The names of the city per language. Left out, they are read from the
   * tags of the boundary relation in the city's languages.
   */
  names: localizedNamesSchema.optional(),
  /** How far beyond the boundary the pedestrian graph is cut (ADR-0009, point 10). */
  graphMarginMeters: z.int().min(0).max(50_000),
  /** An IANA time zone. */
  timeZone: z.string().min(1).max(64),
  /** The languages the Places are named in, the local one first. */
  languages: z.array(localeCodeSchema).min(1),
  /** The calendar the city follows, with the documents its days are taken from. */
  holidayCalendar: z.strictObject({
    holidayCalendarId: identifierSchema,
    sources: z.array(citationSchema).min(1),
    days: seedHolidayCalendarsSchema.element.shape.days,
  }),
  /**
   * The areas of the city: the administrative divisions of the map at this
   * level whose middle lies inside the city, with their names.
   */
  areas: z.strictObject({
    adminLevel: z.string().regex(/^\d{1,2}$/),
    /** The relations of the areas opened to a Curator (ADR-0030, point 15); none by default. */
    openedToCurator: z.array(z.int().min(1)).default([]),
  }),
  /** The ISO 4217 code a free entry is written in: a known price of zero needs a currency. */
  currency: z.string().regex(/^[A-Z]{3}$/),
  /**
   * Words that make a named street a Place of nature — an embankment — in
   * the languages of the city's street names, in lower case. One Place per
   * name.
   */
  embankmentWords: z.array(z.string().min(1).max(64)).default([]),
  extract: extractSchema,
  map: mapSchema,
});

/** A city file, read and checked. */
export type CityFile = z.infer<typeof cityFileSchema>;

/** The file of a city is not as the format says. */
export class CityFileError extends Error {
  constructor(
    readonly origin: string,
    readonly problems: readonly string[],
  ) {
    super(
      `The city file ${origin} cannot be read:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
    );
    this.name = 'CityFileError';
  }
}

/** A city file from its content, already parsed as JSON. */
export function cityFileOf(content: unknown, origin: string): CityFile {
  const parsed = cityFileSchema.safeParse(content);
  if (!parsed.success) {
    throw new CityFileError(
      origin,
      parsed.error.issues.map(
        (issue) => `${issue.path.length === 0 ? '' : `${issue.path.join('.')}: `}${issue.message}`,
      ),
    );
  }

  const file = parsed.data;
  const problems: string[] = [];
  if (!file.regions.some((region) => region.regionId === file.regionId)) {
    problems.push(`regionId: the region "${file.regionId}" is not among the regions`);
  }
  if (new Set(file.languages).size !== file.languages.length) {
    problems.push('languages: a language is named twice');
  }
  if (problems.length > 0) throw new CityFileError(origin, problems);
  return file;
}

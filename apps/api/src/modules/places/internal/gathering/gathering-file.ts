import {
  attributeValueSchema,
  boundarySchema,
  licenceClassSchema,
  localeCodeSchema,
  placeAttributeKeySchema,
  regionSchema,
} from '@promenade/contracts';
import { z } from 'zod';

/**
 * What a gathering of the base of Places reads for a country (S1.3-04;
 * ADR-0030, points 8 and 14): everything about the country that is not in
 * its Sources, written as data — a file per country, read by the job
 * `places-gather`. The code knows no country; a new country is a new file
 * (`PLC-8`, `NFR-21`).
 */

const identifierSchema = z.string().min(1).max(128);
const sourceIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a Source is lower-case words joined by hyphens')
  .max(64);

export const gatheringFileSchema = z.strictObject({
  about: z.string().optional(),
  /** The country: a region without a parent, the area of the gathering in the ledger. */
  regionId: identifierSchema,
  /** The regions of the country, a parent before its children; those the base lacks are added. */
  regions: z.array(regionSchema).min(1),
  /**
   * The ground the Sources are read over: the country's boundary, written
   * once from its extract. A Place outside every city of it lies in the
   * country's region.
   */
  boundary: boundarySchema,
  /** The output languages, the local one first: every Place is named in each. */
  languages: z.array(localeCodeSchema).min(1),
  /** The ISO 4217 code a free entry is written in. */
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Words that make a named street an embankment, in lower case. */
  embankmentWords: z.array(z.string().min(1).max(64)).default([]),
  /** The map Source: the dated extract of the country. */
  extract: z.strictObject({
    sourceId: sourceIdSchema,
    address: z.url(),
    checksumAddress: z.url().optional(),
    upstreamDate: z.iso.date(),
    licence: licenceClassSchema.default('open'),
  }),
  wikidata: z.strictObject({
    sourceId: sourceIdSchema,
    /** The properties of heritage a record keeps: the designation and the codes of the country's register. */
    heritageProperties: z.array(z.string().regex(/^P[1-9][0-9]*$/)),
  }),
  names: z.strictObject({
    /** The Sources whose names are taken, the first first (ADR-0030, point 19). */
    rank: z.array(sourceIdSchema).min(1),
    /**
     * The schemes names are romanised by, as files beside the data of the
     * application — the country's own official romanisation (the owner's
     * answer of 13 December 2026), by the language a name is written in.
     */
    transliteration: z.array(z.string().min(1)),
  }),
  matching: z.strictObject({
    /** The kinds of Place each class of Wikidata fits. */
    classKinds: z.record(z.string().min(1), z.array(identifierSchema)).default({}),
    /** The classes whose items are no Place: streets, stops, companies. */
    notPlaceClasses: z.array(z.string().min(1)).default([]),
  }),
  /** The cities whose streets are read from the extract this gathering keeps (ADR-0031, point 16). */
  streetsFor: z.array(identifierSchema).default([]),
});
export type GatheringFile = z.infer<typeof gatheringFileSchema>;

/**
 * The decisions a Curator made on the Places of a town, as data: what the
 * fixed town carried in its seed beside what its Sources say — a Venue
 * selected, a hall marked manual, a radius, a visit time, a price, a parking
 * point. They are written through the Curator's path, as change records
 * accepted as they are made, by the job that gathers the town; a decision
 * the Place holds already writes nothing.
 */
export const curatorDecisionsSchema = z.strictObject({
  about: z.string().optional(),
  decisions: z.array(
    z.strictObject({
      /** The record of a Source the Place is linked to: `<Source> <record>`. */
      place: z.strictObject({ sourceId: sourceIdSchema, recordId: z.string().min(1) }),
      /** What the Curator set, by attribute. */
      set: z.record(placeAttributeKeySchema, attributeValueSchema),
      note: z.string().max(2000).optional(),
      /** The key the Place has in a seed of the same town, for whoever reads the file. */
      seedKey: z.string().optional(),
    }),
  ),
});
export type CuratorDecisions = z.infer<typeof curatorDecisionsSchema>;

/** A file of the gathering is not as its format says. */
export class GatheringFileError extends Error {
  constructor(
    readonly origin: string,
    readonly problems: readonly string[],
  ) {
    super(
      `The file ${origin} cannot be read:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
    );
    this.name = 'GatheringFileError';
  }
}

/** A file read with its schema, its problems named. */
export function parsedAs<Schema extends z.ZodType>(
  schema: Schema,
  content: unknown,
  origin: string,
): z.infer<Schema> {
  const parsed = schema.safeParse(content);
  if (!parsed.success) {
    throw new GatheringFileError(
      origin,
      parsed.error.issues.map(
        (issue) => `${issue.path.length === 0 ? '' : `${issue.path.join('.')}: `}${issue.message}`,
      ),
    );
  }
  return parsed.data;
}

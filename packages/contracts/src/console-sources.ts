/**
 * The Sources tab of the console (S1.3-08; `PLC-7`, `CUR-12`; ADR-0030,
 * points 7, 10, 11, 15; ADR-0031, points 15, 17, 19, 21): each Source with
 * its licence, its last run, its records, the share matched and its errors;
 * the Places counted by country, region and city; the queue of doubtful
 * matches; the table of Freshness Checks with their switches, intervals,
 * start by hand and runs; what the website Freshness Check found; and the
 * Places to check in person.
 */
import { z } from 'zod';

import { changeRefSchema, placeRefSchema } from './console.ts';
import { geoPointSchema, localizedNamesSchema, placeNameSchema } from './places.ts';
import { changeRecordSchema, keyPlaceValueSchema } from './place-changes.ts';

const identifierSchema = z.string().min(1).max(128);
const instantSchema = z.iso.datetime({ offset: true });
const count = z.int().min(0);
const perMille = z.int().min(0).max(1000);
const noteSchema = z.string().trim().max(2000).nullable().optional();

// ── Sources ─────────────────────────────────────────────────────────────────

/** What a Source is to the base: the map, Wikidata, a Source of popularity, the Places' own websites. */
export const sourceRoles = ['map', 'wikidata', 'popularity', 'websites'] as const;
export const sourceRoleSchema = z.enum(sourceRoles);
export type SourceRole = z.infer<typeof sourceRoleSchema>;

/** How a Source's records meet the Places: it is the base itself, it is matched by a share, linked by an identifier, or read at the Place's address. */
export const sourceMatchingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('base') }),
  z.strictObject({ kind: z.literal('share'), perMille }),
  z.strictObject({ kind: z.literal('by-link') }),
  z.strictObject({ kind: z.literal('by-address') }),
]);
export type SourceMatching = z.infer<typeof sourceMatchingSchema>;

/** One Source as the table of the tab shows it, from the ledger of its runs (ADR-0030, point 10). */
export const consoleSourceSchema = z.strictObject({
  sourceId: identifierSchema,
  role: sourceRoleSchema,
  /** The Freshness Check that reads it again, which "start" launches. */
  checkId: identifierSchema,
  /** The licence of what it gives, by name (`ODbL-1.0`); `null` when no run says. */
  licence: z.string().max(128).nullable(),
  /** Over what it was last read: the country, a region, the city. */
  scope: z.enum(['country', 'region', 'city']),
  lastRun: z
    .strictObject({
      at: instantSchema,
      state: z.enum(['succeeded', 'failed']),
      /** Records it read; `null` when it failed. */
      records: z.int().min(0).nullable(),
      /** Requests that failed or were throttled. */
      unanswered: count,
    })
    .nullable(),
  matching: sourceMatchingSchema,
});
export type ConsoleSource = z.infer<typeof consoleSourceSchema>;

/** How many Places the base holds in a country, a region, a city, and how many no Curator reviewed. */
export const coverageLineSchema = z.strictObject({
  id: identifierSchema,
  names: localizedNamesSchema,
  places: count,
  /** Places no Curator decided anything of (ADR-0030, point 11): shown as exactly that. */
  unreviewed: count,
});
export type CoverageLine = z.infer<typeof coverageLineSchema>;

/** A doubtful pair (ADR-0030, point 7): a record of a Source between the two thresholds of matching, and the Place it may be. */
export const doubtfulPairSchema = z.strictObject({
  sourceId: identifierSchema,
  /** What the record's Source is to the base, which names it for people. */
  sourceRole: sourceRoleSchema,
  recordId: z.string().min(1).max(256),
  record: z.strictObject({
    names: z.array(z.string().max(512)),
    /** The classes of the record, by the Source's identifiers. */
    classes: z.array(z.string().max(64)),
    location: geoPointSchema.nullable(),
  }),
  place: z.strictObject({
    placeId: identifierSchema,
    kindId: identifierSchema,
    names: z.array(placeNameSchema),
    location: geoPointSchema,
    /** The record of the map the Place is linked to, when it is. */
    mapRecord: z.string().max(256).nullable(),
  }),
  distanceMeters: count,
  /** The score of the pair, per mille, and the likeness of the names. */
  score: perMille,
  nameScore: perMille,
  areaId: identifierSchema,
  createdAt: instantSchema,
});
export type DoubtfulPair = z.infer<typeof doubtfulPairSchema>;

export const consoleSourcesSchema = z.strictObject({
  cityId: identifierSchema,
  sources: z.array(consoleSourceSchema),
  coverage: z.strictObject({
    country: coverageLineSchema.nullable(),
    region: coverageLineSchema.nullable(),
    city: coverageLineSchema,
  }),
  doubtful: z.strictObject({
    /** Records of the queue's Sources linked to no Place in the city's areas. */
    unlinked: count,
    /** Pairs a Curator decided. */
    decided: count,
    pairs: z.array(doubtfulPairSchema),
  }),
});
export type ConsoleSources = z.infer<typeof consoleSourcesSchema>;

/** A Curator's decision on a doubtful pair: one Place, or two different ones (remembered). */
export const consoleDoubtfulDecisionSchema = z.strictObject({
  sourceId: identifierSchema,
  recordId: z.string().min(1).max(256),
  placeId: identifierSchema,
  decision: z.enum(['same', 'different']),
  note: noteSchema,
});
export type ConsoleDoubtfulDecision = z.infer<typeof consoleDoubtfulDecisionSchema>;

export const consoleDoubtfulAnswerSchema = z.strictObject({ decided: z.boolean() });
export type ConsoleDoubtfulAnswer = z.infer<typeof consoleDoubtfulAnswerSchema>;

// ── Freshness Checks ────────────────────────────────────────────────────────

/** What a Freshness Check found, as its row says it. */
export const checkFindingSchema = z.discriminatedUnion('kind', [
  /** It has not run yet. */
  z.strictObject({ kind: z.literal('not-run') }),
  /** It is switched off. */
  z.strictObject({ kind: z.literal('off') }),
  /** Changes it wrote in the last thirty days. */
  z.strictObject({ kind: z.literal('changes'), count: z.int().min(1) }),
  /** It ran and found nothing new in thirty days. */
  z.strictObject({ kind: z.literal('nothing-new') }),
  /** The website check: the share of websites that answered its last reading. */
  z.strictObject({ kind: z.literal('answering'), perMille }),
]);
export type CheckFinding = z.infer<typeof checkFindingSchema>;

/** A row of the table of Freshness Checks (ADR-0031, point 15). Each is free (point 20). */
export const consoleFreshnessCheckSchema = z.strictObject({
  checkId: identifierSchema,
  everyDays: z.int().min(1).max(366),
  enabled: z.boolean(),
  lastRunAt: instantSchema.nullable(),
  nextRunAt: instantSchema,
  lastOutcome: z.enum(['succeeded', 'failed', 'launch-failed']).nullable(),
  /** Why it failed last, for developers; the console says it failed. */
  lastFailure: z.string().max(2000).nullable(),
  found: checkFindingSchema,
});
export type ConsoleFreshnessCheck = z.infer<typeof consoleFreshnessCheckSchema>;

export const consoleFreshnessChecksSchema = z.strictObject({
  checks: z.array(consoleFreshnessCheckSchema),
});
export type ConsoleFreshnessChecks = z.infer<typeof consoleFreshnessChecksSchema>;

/** One run of a check, as its ledger shows it: what it read, proposed and applied, and how it ended. */
export const checkRunSchema = z.strictObject({
  runId: identifierSchema,
  at: instantSchema,
  read: z.int().min(0).nullable(),
  proposed: count,
  applied: count,
  outcome: z.enum(['succeeded', 'held', 'failed']),
});
export type CheckRun = z.infer<typeof checkRunSchema>;

export const consoleCheckRunsSchema = z.strictObject({
  checkId: identifierSchema,
  runs: z.array(checkRunSchema),
});
export type ConsoleCheckRuns = z.infer<typeof consoleCheckRunsSchema>;

/** The intervals the console offers, in days: a day, a week, a month, a quarter. */
export const checkIntervalPresets = [1, 7, 30, 91] as const;

/** Switches a check on or off, or changes how often it runs. */
export const consoleCheckChangeSchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    everyDays: z.int().min(1).max(366).optional(),
    note: noteSchema,
  })
  .refine(
    (change) => change.enabled !== undefined || change.everyDays !== undefined,
    'Say what to change: enabled, everyDays or both.',
  );
export type ConsoleCheckChange = z.infer<typeof consoleCheckChangeSchema>;

export const consoleCheckStartAnswerSchema = z.strictObject({
  checkId: identifierSchema,
  launch: z.strictObject({ launchId: identifierSchema, launched: z.boolean() }),
});
export type ConsoleCheckStartAnswer = z.infer<typeof consoleCheckStartAnswerSchema>;

// ── Websites and Places to check in person ──────────────────────────────────

/** A Place as the lists of the tab name it. */
export const listedPlaceSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  names: z.array(placeNameSchema),
  keyPlace: keyPlaceValueSchema,
  views: z.int().min(0).nullable(),
});
export type ListedPlace = z.infer<typeof listedPlaceSchema>;

/**
 * What the website Freshness Check read on a Place's own website and left
 * for the Curator (ADR-0031, point 17): the address, when, the hash of the
 * page and the fragment around a time range — never the page — beside the
 * hours the base holds, for the Curator to enter the hours or dismiss it.
 */
export const websiteFragmentSchema = z.strictObject({
  readingId: identifierSchema,
  place: listedPlaceSchema,
  address: z.url().max(2048),
  checkedAt: instantSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  fragment: z.string().max(2000),
  /** Hours the page's schema.org markup gave, as the map writes them; `null` when it has none. */
  markupHours: z.string().max(2048).nullable(),
  current: z.strictObject({
    openingHours: z.string().max(2048).nullable(),
    setBy: changeRefSchema.nullable(),
    /** Whether the hours of the base can be read by the planner. */
    readable: z.boolean(),
  }),
});
export type WebsiteFragment = z.infer<typeof websiteFragmentSchema>;

/** Why a Place is on the list to check in person (ADR-0031, points 8 and 19). */
export const inPersonReasons = ['no-website', 'website-gone'] as const;
export const inPersonReasonSchema = z.enum(inPersonReasons);
export type InPersonReason = z.infer<typeof inPersonReasonSchema>;

/**
 * A Place to check in person (ADR-0031, point 19): one never confirmed
 * first, then the oldest confirmation; at one age a Key Place before others,
 * then the more popular.
 */
export const inPersonPlaceSchema = z.strictObject({
  place: listedPlaceSchema,
  reason: inPersonReasonSchema,
  /** When its status was last confirmed; `null` when never since it was gathered. */
  lastConfirmedAt: instantSchema.nullable(),
});
export type InPersonPlace = z.infer<typeof inPersonPlaceSchema>;

export const consoleWebsitesSchema = z.strictObject({
  cityId: identifierSchema,
  figures: z.strictObject({
    /** Websites read in the last reading of each, in the city's areas opened to a Curator. */
    read: count,
    /** Shares of those, per mille; `null` when none was read. */
    answering: perMille.nullable(),
    notAnswering: perMille.nullable(),
    hoursInMarkup: perMille.nullable(),
    hoursInText: perMille.nullable(),
  }),
  fragments: z.array(websiteFragmentSchema),
  inPerson: z.array(inPersonPlaceSchema),
});
export type ConsoleWebsites = z.infer<typeof consoleWebsitesSchema>;

/** Enter the hours a fragment shows: they become an accepted change with the fragment as its evidence. */
export const consoleEnterHoursSchema = z.strictObject({
  openingHours: z.string().trim().min(1).max(2048),
  note: noteSchema,
});
export type ConsoleEnterHours = z.infer<typeof consoleEnterHoursSchema>;

export const consoleReadingAnswerSchema = z.strictObject({
  readingId: identifierSchema,
  state: z.enum(['open', 'entered', 'dismissed']),
  records: z.array(changeRecordSchema),
});
export type ConsoleReadingAnswer = z.infer<typeof consoleReadingAnswerSchema>;

/** A Curator confirms a Place as it stands, from the list to check in person. */
export const consoleConfirmSchema = z.strictObject({ note: noteSchema });
export type ConsoleConfirm = z.infer<typeof consoleConfirmSchema>;

export const consoleConfirmAnswerSchema = z.strictObject({
  place: placeRefSchema,
  records: z.array(changeRecordSchema),
});
export type ConsoleConfirmAnswer = z.infer<typeof consoleConfirmAnswerSchema>;

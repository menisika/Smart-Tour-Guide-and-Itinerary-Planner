/**
 * What the internal console reads and sends (S1.3-05; `CUR-5`, `CUR-6`,
 * `CUR-12`, `PLC-1`, `PLC-11`, `PLC-12`): the Place as a Curator sees it —
 * every attribute with the change record that set it and the one that last
 * confirmed it —, the list of Places of a city, the history of a Place with
 * what can be undone, the opening hours resolved over a fortnight, and the
 * Curator's operations: edits, merge, split, move.
 *
 * Every console endpoint is `internal` and names the role it needs
 * (`endpoints.ts`); every one that changes something writes one entry of the
 * audit log in the transaction of its change (`ACC-8`).
 */
import { z } from 'zod';

import { internalRoleSchema } from './internal-roles.ts';
import { localeCodeSchema } from './locale.ts';
import {
  attributeValueSchema,
  changeOriginSchema,
  changeRecordSchema,
  changeStateSchema,
  keyPlaceValueSchema,
  placeAttributeKeySchema,
  sourceRecordRefSchema,
} from './place-changes.ts';
import {
  boundarySchema,
  geoPointSchema,
  hoursConfidenceSchema,
  localizedNamesSchema,
  placeKindRoleSchema,
  placeNameSchema,
  priceSchema,
} from './places.ts';
import { placeExperienceSchema, placeStatusSchema, travelModeSchema } from './planning.ts';

const identifierSchema = z.string().min(1).max(128);
const dateSchema = z.iso.date();
const instantSchema = z.iso.datetime({ offset: true });

// ── Errors ──────────────────────────────────────────────────────────────────

/** The codes the console's endpoints answer with besides the general ones. */
export const consoleErrorCodes = [
  /** The base holds no Place with this identifier. */
  'console.place-unknown',
  /** The base holds no city with this identifier. */
  'console.city-unknown',
  /** No change record with this identifier. */
  'console.change-unknown',
  /** The Place was merged into another; it is changed there. */
  'console.place-merged',
  /** The edit does not fit the Place: a boundary of a Place that is no Territory, a Venue's selection of another kind, a kind the base does not keep. */
  'console.edit-refused',
  /** The change cannot be undone: it changed nothing, or a later record changed the same attribute. */
  'console.undo-refused',
  /** The two Places cannot be merged: they are one, or one was merged already. */
  'console.merge-refused',
  /** The records named cannot be split off: none is the Place's, or all of them are. */
  'console.split-refused',
  /** The change record is not a Proposed Change any more: a Curator or a newer record decided it. */
  'console.change-decided',
  /** The records named are not one open group of a low-risk sort, or not all of it. */
  'console.group-refused',
  /** No run with this identifier was held. */
  'console.held-run-unknown',
  /** The held run was released, discarded or superseded already. */
  'console.held-run-decided',
  /** No Freshness Check with this identifier. */
  'console.check-unknown',
  /** No reading of a website with this identifier. */
  'console.reading-unknown',
  /** The reading of a website was answered already. */
  'console.reading-decided',
  /** The hours given cannot be read: the planner would not know when the Place is open. */
  'console.hours-unreadable',
] as const;
export type ConsoleErrorCode = (typeof consoleErrorCodes)[number];

// ── Who is asking ───────────────────────────────────────────────────────────

/** The roles the person holds, as the database says: what the console opens to them. */
export const consoleMeSchema = z.strictObject({ roles: z.array(internalRoleSchema) });
export type ConsoleMe = z.infer<typeof consoleMeSchema>;

// ── Where a value came from ─────────────────────────────────────────────────

/**
 * A change record as provenance of a value (`PLC-1`; ADR-0031, point 4): who
 * or what said it, the record of the Source it was read from with the licence
 * of that Source, and the day what it says was read — the day a Source was
 * read, or the day a Curator or a rule wrote it.
 */
export const changeRefSchema = z.strictObject({
  recordId: identifierSchema,
  origin: changeOriginSchema,
  state: changeStateSchema,
  /** When the record was written. */
  at: instantSchema,
  /** The Source's own identifier of the record it read: `way/9001`, `Q42`; `null` for any other origin. */
  sourceRecord: z.string().max(256).nullable(),
  /** The licence of that Source, by name (`ODbL-1.0`); `null` for any other origin. */
  licence: z.string().max(64).nullable(),
  /** The day what the record says was read. */
  checkedOn: dateSchema,
});
export type ChangeRef = z.infer<typeof changeRefSchema>;

/** An attribute of a Place: its value, the record that set it and the one that last confirmed it. */
export const attributeStateSchema = z.strictObject({
  value: attributeValueSchema,
  setBy: changeRefSchema.nullable(),
  confirmedBy: changeRefSchema.nullable(),
});
export type AttributeState = z.infer<typeof attributeStateSchema>;

// ── The Place as a Curator sees it ──────────────────────────────────────────

/** Another Place named on a page: its identifier, names, kind and where it stands. */
export const placeRefSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  names: z.array(placeNameSchema),
  location: geoPointSchema,
});
export type PlaceRef = z.infer<typeof placeRefSchema>;

/** An area of a city, by its names. */
export const consoleAreaSchema = z.strictObject({
  areaId: identifierSchema,
  names: localizedNamesSchema,
  openedToCurator: z.boolean(),
});
export type ConsoleArea = z.infer<typeof consoleAreaSchema>;

/** A record of a Source linked to the Place, and how the link was made. */
export const consoleLinkSchema = z.strictObject({
  sourceId: identifierSchema,
  recordId: z.string().min(1).max(256),
  linkedBy: z.string().min(1).max(32),
});
export type ConsoleLink = z.infer<typeof consoleLinkSchema>;

/**
 * A Place with everything it holds, each attribute traced to its record
 * (acceptance of §4.3: every attribute shown to a person can be traced to its
 * source in the console).
 *
 * `attributes` holds every attribute the Place has by its key: `kindId`,
 * `status`, `openingHours`, `name:<language>`, `parking:<Travel Mode>`,
 * `theme:<theme>`, `keyPlace` and the rest, with the values `place-changes.ts`
 * describes.
 */
export const consolePlaceSchema = z.strictObject({
  placeId: identifierSchema,
  regionId: identifierSchema,
  cityId: identifierSchema.nullable(),
  /** The languages of the Place's city, the local one first: those it is named in. */
  languages: z.array(localeCodeSchema),
  attributes: z.record(placeAttributeKeySchema, attributeStateSchema),
  /** The Place has a boundary: it is a Territory. */
  isTerritory: z.boolean(),
  /** A Territory with no known Entrance, open on all sides and flagged for the Curator (§4.3). */
  flaggedNoEntrance: z.boolean(),
  parent: placeRefSchema.nullable(),
  nested: z.array(placeRefSchema),
  area: consoleAreaSchema.nullable(),
  links: z.array(consoleLinkSchema),
  /** The Place it was merged into: its identifier resolves there. */
  mergedInto: placeRefSchema.nullable(),
  /** The Places merged into this one, each with the records it brought: a split gives them back. */
  mergedFrom: z.array(
    z.strictObject({ place: placeRefSchema, links: z.array(sourceRecordRefSchema) }),
  ),
  /**
   * Why a job may not merge, split or close it (ADR-0030, point 2): a Curator
   * decided something of it, or a saved Route, a copy or a Route Page refers
   * to it. Its merge and split are the Curator's decision.
   */
  protection: z.strictObject({ curatorDecided: z.boolean(), referred: z.boolean() }),
});
export type ConsolePlace = z.infer<typeof consolePlaceSchema>;

// ── The list of Places ──────────────────────────────────────────────────────

/** Which Places the list shows: all, the Key Places, or the Territories flagged for having no Entrance. */
export const consolePlacesShows = ['all', 'key', 'flagged'] as const;
export const consolePlacesSorts = ['views', 'name'] as const;
/** The most Places one answer of the list holds: enough for the map of a large city. */
export const MAX_CONSOLE_PLACES = 10_000;

const wholeNumber = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

/**
 * A search of the list of Places (`CUR-5`): a part of a name in any
 * language, a kind, an area, a status; all of them, the Key Places or the
 * flagged; sorted by page views or by name, or by distance from a Place.
 */
export const consolePlacesQuerySchema = z.strictObject({
  q: z.string().trim().min(1).max(256).optional(),
  kind: identifierSchema.optional(),
  area: identifierSchema.optional(),
  status: placeStatusSchema.optional(),
  show: z.enum(consolePlacesShows).optional(),
  sort: z.enum(consolePlacesSorts).optional(),
  /** Nearest first from this Place, within `within` metres; the Place itself is left out. */
  near: identifierSchema.optional(),
  within: wholeNumber(1, 5000).optional(),
  limit: wholeNumber(1, MAX_CONSOLE_PLACES).optional(),
  offset: wholeNumber(0, 1_000_000).optional(),
});
export type ConsolePlacesQuery = z.infer<typeof consolePlacesQuerySchema>;

/** One row of the list. */
export const consolePlaceRowSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  names: z.array(placeNameSchema),
  status: placeStatusSchema,
  hidden: z.boolean(),
  curatorSelected: z.boolean(),
  /** The area the Place stands in, if any. */
  areaId: identifierSchema.nullable(),
  location: geoPointSchema,
  isTerritory: z.boolean(),
  nestedCount: z.int().min(0),
  entranceCount: z.int().min(0),
  flaggedNoEntrance: z.boolean(),
  /** Its own hours, as written, with their confidence; `null` when it states none. */
  hours: z.strictObject({ openingHours: z.string(), confidence: hoursConfidenceSchema }).nullable(),
  /** How often its articles were read over a year (the Source `qrank`); `null` when no Source says. */
  views: z.int().min(0).nullable(),
  keyPlace: keyPlaceValueSchema,
  /** From the Place `near` names, in whole metres; `null` without it. */
  distanceMeters: z.int().min(0).nullable(),
});
export type ConsolePlaceRow = z.infer<typeof consolePlaceRowSchema>;

export const consolePlacesSchema = z.strictObject({
  cityId: identifierSchema,
  counts: z.strictObject({
    places: z.int().min(0),
    territories: z.int().min(0),
    keyPlaces: z.int().min(0),
    territoriesWithoutEntrance: z.int().min(0),
  }),
  /** How the Key Places got on the list, and how many a Curator took off it. */
  keyPlaces: z.strictObject({
    views: z.int().min(0),
    heritage: z.int().min(0),
    curator: z.int().min(0),
    removedByCurator: z.int().min(0),
  }),
  areas: z.array(consoleAreaSchema),
  kinds: z.array(z.strictObject({ kindId: identifierSchema, role: placeKindRoleSchema })),
  /** How many Places the search finds, of which `places` is the page asked for. */
  matching: z.int().min(0),
  places: z.array(consolePlaceRowSchema),
});
export type ConsolePlaces = z.infer<typeof consolePlacesSchema>;

// ── History ─────────────────────────────────────────────────────────────────

/** Why a change cannot be undone (ADR-0031, point 5). */
export const undoRefusals = ['not-a-change', 'not-applied', 'changed-since'] as const;
export const undoRefusalSchema = z.enum(undoRefusals);
export type UndoRefusal = z.infer<typeof undoRefusalSchema>;

export const undoabilitySchema = z.discriminatedUnion('allowed', [
  z.strictObject({ allowed: z.literal(true) }),
  z.strictObject({
    allowed: z.literal(false),
    reason: undoRefusalSchema,
    /** The later record that changed the same attribute, for `changed-since`. */
    later: z.strictObject({ recordId: identifierSchema, at: instantSchema }).nullable(),
  }),
]);
export type Undoability = z.infer<typeof undoabilitySchema>;

/**
 * The history of a Place (`PLC-12`, `CUR-12`): its change records in the
 * order they were written, and the records of other Places that name it — a
 * Place merged into it, one split off it —, each with the licence of its
 * Source and whether it can be undone.
 */
export const consoleHistorySchema = z.strictObject({
  placeId: identifierSchema,
  entries: z.array(
    z.strictObject({
      record: changeRecordSchema,
      licence: z.string().max(64).nullable(),
      undo: undoabilitySchema,
    }),
  ),
  /** The other Places the entries name. */
  places: z.array(placeRefSchema),
});
export type ConsoleHistory = z.infer<typeof consoleHistorySchema>;

// ── Opening hours over a fortnight ──────────────────────────────────────────

export const consoleHoursQuerySchema = z.strictObject({
  /**
   * Hours to try in place of the Place's own, as the map writes them; empty
   * for none. Without it, the hours the Place holds.
   */
  openingHours: z.string().max(2048).optional(),
  /** The first day, `YYYY-MM-DD`, by the city's calendar; today in the city without it. */
  firstDay: dateSchema.optional(),
});
export type ConsoleHoursQuery = z.infer<typeof consoleHoursQuerySchema>;

/** The days the console resolves hours for: the horizon of a city version (ADR-0029, point 2). */
export const CONSOLE_HOURS_DAYS = 14;

/**
 * The opening hours of a Place resolved into intervals over two weeks, as
 * the planner would see them (ADR-0029, point 2) — with the hours given, for
 * a preview before an edit is saved, or with its own.
 */
export const consoleHoursSchema = z.strictObject({
  placeId: identifierSchema,
  /** The zone of the city's clock; `null` for a Place outside every city. */
  timeZone: z.string().nullable(),
  firstDay: dateSchema,
  days: z.int().min(1),
  /** The hours given in the request stand in for the Place's own. */
  proposed: z.boolean(),
  confidence: hoursConfidenceSchema,
  /** When the Place and every Territory above it are open, in whole seconds since the epoch; `null` when nothing is known. */
  intervals: z
    .array(z.strictObject({ opensAt: z.int().min(0), closesAt: z.int().min(0) }))
    .nullable(),
  warnsOfUnknownHours: z.boolean(),
  /** The levels that bind it: the Place, then each Territory above it, with their own hours. */
  levels: z.array(
    z.strictObject({
      place: placeRefSchema,
      openingHours: z.string().nullable(),
      confidence: hoursConfidenceSchema.nullable(),
    }),
  ),
});
export type ConsoleHours = z.infer<typeof consoleHoursSchema>;

// ── The Curator's operations ────────────────────────────────────────────────

/** A Curator's note to an operation (ADR-0031, point 3). */
const noteSchema = z.string().trim().max(2000).nullable().optional();

/**
 * One edit of an attribute by a Curator (`CUR-5`, `CUR-6`, `PLC-9`): a change
 * record accepted as it is made, which outranks every Source (ADR-0030,
 * point 3). A name is the Curator's own text, marked so; a Key Place is on
 * the list or off it, marked as the Curator's.
 */
export const curatorEditSchema = z.discriminatedUnion('attribute', [
  z.strictObject({ attribute: z.literal('kindId'), value: identifierSchema }),
  z.strictObject({ attribute: z.literal('experience'), value: placeExperienceSchema }),
  z.strictObject({ attribute: z.literal('status'), value: placeStatusSchema }),
  z.strictObject({
    attribute: z.literal('typicalVisitSeconds'),
    value: z.int().min(0).max(86_400),
  }),
  z.strictObject({ attribute: z.literal('manual'), value: z.boolean() }),
  z.strictObject({
    attribute: z.literal('triggerRadiusMeters'),
    value: z.int().min(1).max(2000).nullable(),
  }),
  z.strictObject({ attribute: z.literal('hidden'), value: z.boolean() }),
  z.strictObject({ attribute: z.literal('curatorSelected'), value: z.boolean() }),
  z.strictObject({ attribute: z.literal('keyPlace'), value: z.boolean() }),
  z.strictObject({ attribute: z.literal('location'), value: geoPointSchema }),
  z.strictObject({ attribute: z.literal('boundary'), value: boundarySchema.nullable() }),
  z.strictObject({ attribute: z.literal('entrances'), value: z.array(geoPointSchema).max(200) }),
  z.strictObject({
    attribute: z.literal('openingHours'),
    value: z
      .strictObject({
        openingHours: z.string().trim().min(1).max(2048),
        hoursConfidence: hoursConfidenceSchema,
      })
      .nullable(),
  }),
  z.strictObject({ attribute: z.literal('price'), value: priceSchema.nullable() }),
  z.strictObject({ attribute: z.literal('ticketRequired'), value: z.boolean().nullable() }),
  z.strictObject({
    attribute: z.literal('parking'),
    travelMode: travelModeSchema,
    value: geoPointSchema.nullable(),
  }),
  z.strictObject({
    attribute: z.literal('name'),
    locale: localeCodeSchema,
    value: z.string().trim().min(1).max(512).nullable(),
  }),
]);
export type CuratorEdit = z.infer<typeof curatorEditSchema>;

/** The attribute an edit changes, as change records name it: `name:en`, `parking:car`. */
export function attributeOfEdit(edit: CuratorEdit): string {
  if (edit.attribute === 'name') return `name:${edit.locale}`;
  if (edit.attribute === 'parking') return `parking:${edit.travelMode}`;
  return edit.attribute;
}

/** Edits saved together: one transaction, a record each, one entry of the audit log. */
export const consoleEditsSchema = z.strictObject({
  edits: z
    .array(curatorEditSchema)
    .min(1)
    .max(40)
    .refine(
      (edits) => new Set(edits.map(attributeOfEdit)).size === edits.length,
      'An attribute is edited once in a save.',
    ),
  note: noteSchema,
});
export type ConsoleEdits = z.infer<typeof consoleEditsSchema>;

/** What an operation answers: the records it wrote, and the Place as it now stands. */
export const consoleChangeAnswerSchema = z.strictObject({
  records: z.array(changeRecordSchema),
  place: consolePlaceSchema,
});
export type ConsoleChangeAnswer = z.infer<typeof consoleChangeAnswerSchema>;

export const consoleUndoSchema = z.strictObject({ note: noteSchema });
export type ConsoleUndo = z.infer<typeof consoleUndoSchema>;

/** Attributes a merge may take from the Place merged in, in place of the kept one's. */
export const mergeTakenAttributes = ['kindId', 'location', 'experience'] as const;

/**
 * Merges a duplicate into the Place of the page (`PLC-11`): the duplicate
 * keeps its row with a marker, so that its identifier resolves here, and its
 * records of Sources come along; the Curator chooses which attributes are
 * taken from it. Reversed by a split.
 */
export const consoleMergeSchema = z.strictObject({
  mergedPlaceId: identifierSchema,
  take: z.array(z.enum(mergeTakenAttributes)).max(mergeTakenAttributes.length),
  note: noteSchema,
});
export type ConsoleMerge = z.infer<typeof consoleMergeSchema>;

/**
 * Splits records of Sources off the Place of the page (`PLC-11`): when they
 * are those a Place merged in before brought, that Place is given back with
 * its identifier; otherwise a new Place is made of them. `dossier` says
 * whether the Dossier goes to the Place split off.
 */
export const consoleSplitSchema = z.strictObject({
  links: z.array(sourceRecordRefSchema).min(1).max(1000),
  dossier: z.enum(['stays', 'moves']),
  note: noteSchema,
});
export type ConsoleSplit = z.infer<typeof consoleSplitSchema>;

export const consoleSplitAnswerSchema = z.strictObject({
  records: z.array(changeRecordSchema),
  place: consolePlaceSchema,
  /** The Place split off. */
  split: consolePlaceSchema,
});
export type ConsoleSplitAnswer = z.infer<typeof consoleSplitAnswerSchema>;

/**
 * The Place of the page moved: it is closed for good, and its Dossier is
 * re-linked to the Place it is now (§4.3, edge cases; ADR-0031, point 10).
 */
export const consoleMoveSchema = z.strictObject({
  toPlaceId: identifierSchema,
  note: noteSchema,
});
export type ConsoleMove = z.infer<typeof consoleMoveSchema>;

export const consoleMoveAnswerSchema = z.strictObject({
  records: z.array(changeRecordSchema),
  place: consolePlaceSchema,
  /** Whether a Dossier was re-linked; none exists before Dossiers do (S1.4-03). */
  dossierRelinked: z.boolean(),
});
export type ConsoleMoveAnswer = z.infer<typeof consoleMoveAnswerSchema>;

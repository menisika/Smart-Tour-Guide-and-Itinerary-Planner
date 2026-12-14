/**
 * The queue of Proposed Changes in the console (S1.3-08; `PLC-13`, `CUR-12`;
 * ADR-0031, points 12 and 13): what the base could not decide by its stated
 * rules, grouped by run and by sort of change, a Place's changes together,
 * ordered by Key Place, popularity and age; the runs held because they would
 * have changed too much; and what was applied without a person, marked as
 * not reviewed.
 */
import { z } from 'zod';

import { consoleAreaSchema, undoabilitySchema } from './console.ts';
import { localizedNamesSchema, placeKindRoleSchema, placeNameSchema } from './places.ts';
import { attributeValueSchema, changeRecordSchema, keyPlaceValueSchema } from './place-changes.ts';

const identifierSchema = z.string().min(1).max(128);
const instantSchema = z.iso.datetime({ offset: true });
const count = z.int().min(0);
const perMille = z.int().min(0).max(1000);
const noteSchema = z.string().trim().max(2000).nullable().optional();

// ── Sorts of change ─────────────────────────────────────────────────────────

/**
 * What a change does, as the queue groups it: a closure or a reopening, a
 * change of kind, of hours, of contacts (a website or a telephone among the
 * tags), of a name, of where the Place stands, or another attribute. Which of
 * them is of low risk — accepted as a group at once — is data
 * (`apps/api/data/low-risk-changes.json`), never a closure, a move, a change
 * of kind, a merge or a split.
 */
export const changeSorts = [
  'closure',
  'reopening',
  'kind',
  'hours',
  'contacts',
  'name',
  'location',
  'other',
] as const;
export const changeSortSchema = z.enum(changeSorts);
export type ChangeSort = z.infer<typeof changeSortSchema>;

/**
 * Why a Proposed Change waits for a Curator: the row of the routing table of
 * ADR-0031, point 11 that sent it there, read as the Place stands now.
 */
export const waitingReasons = [
  /** A person's Correction: its author is owed an outcome. */
  'correction',
  /** The attribute holds a value a Curator set. */
  'set-by-curator',
  /** A Freshness Check read it from a page. */
  'read-from-page',
  /** A closure, a reopening, a change of kind or a move of a protected Place. */
  'protected-place',
  /** A closure, a reopening, a change of kind or a move in an area opened to a Curator. */
  'opened-area',
  /** Two origins disagree in an area opened to a Curator. */
  'disagreement',
] as const;
export const waitingReasonSchema = z.enum(waitingReasons);
export type WaitingReason = z.infer<typeof waitingReasonSchema>;

/** Why a change was applied without a person (`PLC-13`): it is then not reviewed. */
export const appliedReasons = [
  /** It filled an attribute that held nothing. */
  'filled-empty',
  /** The Source that supplied the value changed it. */
  'same-source',
  /** A rule derived it, or Preparation proposed a name. */
  'derived',
  /** A closure or a change of an unprotected Place where no Curator looks. */
  'unwatched-area',
] as const;
export const appliedReasonSchema = z.enum(appliedReasons);
export type AppliedReason = z.infer<typeof appliedReasonSchema>;

// ── The queue ───────────────────────────────────────────────────────────────

/** Which origins the queue shows: every one, or a Source's, a Freshness Check's, a Correction's. */
export const changeOriginFilters = ['source', 'freshness-check', 'correction'] as const;

/** The order of the queue: Key Places first, then by popularity, then the oldest; or the oldest first. */
export const changeOrders = ['key', 'oldest'] as const;

export const consoleChangesQuerySchema = z.strictObject({
  area: identifierSchema.optional(),
  origin: z.enum(changeOriginFilters).optional(),
  /** A kind of Place. */
  kind: identifierSchema.optional(),
  order: z.enum(changeOrders).optional(),
});
export type ConsoleChangesQuery = z.infer<typeof consoleChangesQuerySchema>;

/** A Place as the queue names it. */
export const queuePlaceSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  names: z.array(placeNameSchema),
  keyPlace: keyPlaceValueSchema,
  /** How often its articles were read over a year; `null` when no Source says. */
  views: z.int().min(0).nullable(),
  areaId: identifierSchema.nullable(),
});
export type QueuePlace = z.infer<typeof queuePlaceSchema>;

/** One open Proposed Change, with the current value beside its evidence. */
export const queueChangeSchema = z.strictObject({
  record: changeRecordSchema,
  /** What the attribute holds now. */
  current: attributeValueSchema,
  sort: changeSortSchema,
  waiting: waitingReasonSchema,
  /** The licence of the Source it came from; `null` for any other origin. */
  licence: z.string().max(128).nullable(),
});
export type QueueChange = z.infer<typeof queueChangeSchema>;

/**
 * A group of the queue: the open Proposed Changes of one run — or of no run,
 * for those a Freshness Check of a page, a Correction or a rule wrote — and
 * of one sort, a Place's changes together.
 */
export const changeGroupSchema = z.strictObject({
  /** `<run or none>:<sort>`: what a batch accept names. */
  groupId: z.string().min(1).max(160),
  sort: changeSortSchema,
  /** The run of a Source that wrote them, with its Source and when it ended; `null` for none. */
  run: z
    .strictObject({
      runId: identifierSchema,
      sourceId: identifierSchema,
      /** The Freshness Check whose Source it is — `map`, `wikidata` —, which names it for people. */
      checkId: identifierSchema.nullable(),
      at: instantSchema,
    })
    .nullable(),
  /** A group of a low-risk sort can be accepted at once (ADR-0031, point 13). */
  lowRisk: z.boolean(),
  places: z.array(
    z.strictObject({ place: queuePlaceSchema, changes: z.array(queueChangeSchema).min(1) }),
  ),
});
export type ChangeGroup = z.infer<typeof changeGroupSchema>;

/** A change applied without a person in the last thirty days, not reviewed. */
export const appliedChangeSchema = z.strictObject({
  record: changeRecordSchema,
  place: queuePlaceSchema,
  sort: changeSortSchema,
  reason: appliedReasonSchema,
  licence: z.string().max(128).nullable(),
});
export type AppliedChange = z.infer<typeof appliedChangeSchema>;

// ── Held runs ───────────────────────────────────────────────────────────────

/**
 * Where a held run stands: `held` while nothing of it is applied;
 * `releasing` once a Curator released it and its job applies it;
 * `released` when it was applied; `discarded` by a Curator; `superseded` by
 * a later run of the same Sources over the same ground, which carries what
 * they say now.
 */
export const heldRunStates = ['held', 'releasing', 'released', 'discarded', 'superseded'] as const;
export const heldRunStateSchema = z.enum(heldRunStates);
export type HeldRunState = z.infer<typeof heldRunStateSchema>;

/**
 * A run held for a Curator (ADR-0031, point 12): it would have closed more
 * Places than the limit, or changed more than the limit's share of the Places
 * of an area, and nothing of it was applied. The limits are data
 * (`apps/api/data/run-limits.json`).
 */
export const heldRunSchema = z.strictObject({
  heldRunId: identifierSchema,
  /** The country or region the run read. */
  regionId: identifierSchema,
  /** The Freshness Check that ran it: `map`, `wikidata`; `null` for a gathering started by hand. */
  checkId: identifierSchema.nullable(),
  /** The Sources it read, by identifier. */
  sourceIds: z.array(identifierSchema),
  heldAt: instantSchema,
  state: heldRunStateSchema,
  /** How many Places it would have closed, and the limit. */
  closures: z.strictObject({ would: count, limit: count }),
  /** The area of which it would have changed the largest share, with the limit; `null` without areas. */
  area: z
    .strictObject({
      areaId: identifierSchema,
      names: localizedNamesSchema,
      places: count,
      changed: count,
      perMille,
      limitPerMille: perMille,
      /** The share is counted only where the run changes at least this many Places of the area. */
      minimumPlaces: count,
    })
    .nullable(),
  /** Whether each limit was passed. */
  over: z.strictObject({ closures: z.boolean(), share: z.boolean() }),
  /** What it would have done, by sort: the bars of the console. */
  would: z.strictObject({
    closures: count,
    kinds: count,
    moves: count,
    hours: count,
    names: count,
    other: count,
    created: count,
  }),
  decidedAt: instantSchema.nullable(),
  decidedBy: identifierSchema.nullable(),
});
export type HeldRun = z.infer<typeof heldRunSchema>;

/** One run of a Source as the history beside a held run shows it. */
export const sourceRunLineSchema = z.strictObject({
  runId: identifierSchema,
  sourceId: identifierSchema,
  at: instantSchema,
  /** Records read; `null` for a run that failed. */
  read: z.int().min(0).nullable(),
  proposed: count,
  applied: count,
  outcome: z.enum(['passed', 'held', 'failed']),
});
export type SourceRunLine = z.infer<typeof sourceRunLineSchema>;

export const consoleHeldRunSchema = z.strictObject({
  run: heldRunSchema,
  /** The runs of its Sources over the same ground, newest first. */
  history: z.array(sourceRunLineSchema),
});
export type ConsoleHeldRun = z.infer<typeof consoleHeldRunSchema>;

// ── The page ────────────────────────────────────────────────────────────────

/** The queue of a city as the console's page of changes reads it. */
export const consoleChangesSchema = z.strictObject({
  cityId: identifierSchema,
  figures: z.strictObject({
    /** Open Proposed Changes of the city, before the filters. */
    waiting: count,
    /** Runs held, nothing of them applied. */
    held: count,
    /** Changes applied without a person in the last thirty days, not reviewed. */
    appliedUnreviewed: count,
    /** Changes of status, kind, hours, names and the rest written in the last thirty days, across the base. */
    significant30Days: count,
    /** The changes of a usual week over the last twelve — the median — and of the busiest. */
    typicalWeek: count,
    worstWeek: count,
  }),
  heldRuns: z.array(heldRunSchema),
  groups: z.array(changeGroupSchema),
  applied: z.array(appliedChangeSchema),
  /** For the filters: the areas of the city and the kinds of Place. */
  areas: z.array(consoleAreaSchema),
  kinds: z.array(z.strictObject({ kindId: identifierSchema, role: placeKindRoleSchema })),
  /** When the map is next read by its Freshness Check; `null` when it is switched off. */
  nextMapCheckAt: instantSchema.nullable(),
});
export type ConsoleChanges = z.infer<typeof consoleChangesSchema>;

/**
 * One change record as the detail of the queue shows it: its evidence beside
 * the current value, the other origins that propose something else for the
 * same attribute side by side, and whether it can be undone.
 */
export const consoleChangeSchema = z.strictObject({
  change: z.strictObject({
    record: changeRecordSchema,
    current: attributeValueSchema,
    sort: changeSortSchema,
    /** Why it waits; `null` once it is decided. */
    waiting: waitingReasonSchema.nullable(),
    /** Why it was applied without a person; `null` for any other record. */
    applied: appliedReasonSchema.nullable(),
    licence: z.string().max(128).nullable(),
  }),
  place: queuePlaceSchema,
  /** Open Proposed Changes of other origins for the same attribute (ADR-0031, point 6). */
  others: z.array(queueChangeSchema),
  /** For a change that was applied or accepted. */
  undo: undoabilitySchema.nullable(),
});
export type ConsoleChange = z.infer<typeof consoleChangeSchema>;

// ── The Curator's answers ───────────────────────────────────────────────────

export const consoleDecisionSchema = z.strictObject({ note: noteSchema });
export type ConsoleDecision = z.infer<typeof consoleDecisionSchema>;

/** Edit and accept: the Curator's value for the attribute of the Proposed Change. */
export const consoleEditAcceptSchema = z.strictObject({
  value: attributeValueSchema,
  note: noteSchema,
});
export type ConsoleEditAccept = z.infer<typeof consoleEditAcceptSchema>;

/** Accepts every Proposed Change of a low-risk group at once: the records the Curator saw. */
export const consoleGroupAcceptSchema = z.strictObject({
  groupId: z.string().min(1).max(160),
  recordIds: z.array(identifierSchema).min(1).max(1000),
  note: noteSchema,
});
export type ConsoleGroupAccept = z.infer<typeof consoleGroupAcceptSchema>;

/** What an answer wrote. */
export const consoleDecisionAnswerSchema = z.strictObject({
  records: z.array(changeRecordSchema),
});
export type ConsoleDecisionAnswer = z.infer<typeof consoleDecisionAnswerSchema>;

/** What releasing or discarding a held run gave: the run, and the launch of the job that applies it. */
export const consoleHeldRunAnswerSchema = z.strictObject({
  run: heldRunSchema,
  launch: z.strictObject({ launchId: identifierSchema, launched: z.boolean() }).nullable(),
});
export type ConsoleHeldRunAnswer = z.infer<typeof consoleHeldRunAnswerSchema>;

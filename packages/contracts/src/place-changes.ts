/**
 * Change records of the base of Places (`PLC-12`, `PLC-13`; ADR-0031,
 * points 1–7): every change to the data of a Place after its first
 * gathering is a record that says what changes, where it comes from, on what
 * evidence and when. It starts as a **Proposed Change** and ends as applied
 * without a person, accepted, rejected or superseded. Records are only ever
 * added: what a record says never changes, and only its state moves on, once,
 * from proposed. The records of a Place in order are its history.
 *
 * The console reads these shapes (S1.3-05, S1.3-08); the places module writes
 * them, and nothing else does.
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import { placeStatusSchema, travelModeSchema, type PlaceStatus } from './planning.ts';

const identifierSchema = z.string().min(1).max(128);

// ── Attributes ──────────────────────────────────────────────────────────────

/**
 * The attributes of a Place that a change record speaks of, as they are
 * named in `Place` of `places.ts`. The Access Rules are three of them; the
 * names, the theme scores and the parking points are one attribute per
 * language, theme and Travel Mode (below).
 */
export const placeRecordedAttributes = [
  'kindId',
  'experience',
  'typicalVisitSeconds',
  'status',
  'parentTerritoryId',
  'manual',
  'triggerRadiusMeters',
  'hidden',
  'curatorSelected',
  'location',
  'boundary',
  'entrances',
  'tags',
  'openingHours',
  'price',
  'ticketRequired',
  'keyPlace',
] as const;
export type PlaceRecordedAttribute = (typeof placeRecordedAttributes)[number];

const recordedAttributeSet: ReadonlySet<string> = new Set(placeRecordedAttributes);
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
const THEME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const travelModeSet: ReadonlySet<string> = new Set(travelModeSchema.options);

/**
 * Whether a text names an attribute a change record may speak of: one of
 * {@link placeRecordedAttributes}, or `name:<language>`, `theme:<theme>`,
 * `parking:<Travel Mode>` — a language and a theme are open identifiers
 * (`NFR-26`), so a new one needs no new attribute.
 */
export function isPlaceAttributeKey(key: string): boolean {
  if (recordedAttributeSet.has(key)) return true;
  const colon = key.indexOf(':');
  if (colon < 0) return false;
  const family = key.slice(0, colon);
  const member = key.slice(colon + 1);
  if (family === 'name') return LANGUAGE_TAG.test(member);
  if (family === 'theme') return member.length <= 128 && THEME.test(member);
  if (family === 'parking') return travelModeSet.has(member);
  return false;
}

/** An attribute a change record speaks of: `status`, `name:en`, `theme:history`, `parking:car`. */
export const placeAttributeKeySchema = z
  .string()
  .min(1)
  .max(160)
  .refine(isPlaceAttributeKey, 'not an attribute of a Place that change records speak of');
export type PlaceAttributeKey = z.infer<typeof placeAttributeKeySchema>;

/** The key of the name of a Place in a language. */
export function nameAttribute(locale: string): string {
  return `name:${localeCodeSchema.parse(locale)}`;
}

/**
 * A value of an attribute as a record keeps it: what the attribute holds in
 * `Place`, as JSON, and `null` for "none" — no name in the language, no
 * parking point, hours not written.
 */
export const attributeValueSchema = z.json();
export type AttributeValue = z.infer<typeof attributeValueSchema>;

// ── Key Places ──────────────────────────────────────────────────────────────

/**
 * How a Place got on its city's list of Key Places (ADR-0030, point 20): by
 * how often its articles are read, by its heritage category — the two the
 * list is seeded from — or because a Curator added it. The value of the
 * attribute `keyPlace` is `{ how }` for a Key Place and `null` for any other.
 */
export const keyPlaceHows = ['views', 'heritage', 'curator'] as const;
export const keyPlaceHowSchema = z.enum(keyPlaceHows);
export type KeyPlaceHow = z.infer<typeof keyPlaceHowSchema>;
export const keyPlaceValueSchema = z.strictObject({ how: keyPlaceHowSchema }).nullable();
export type KeyPlaceValue = z.infer<typeof keyPlaceValueSchema>;

// ── Origin and evidence ─────────────────────────────────────────────────────

/**
 * Where a change comes from — the six origins of ADR-0031, point 2: a
 * Source's new state, a Freshness Check, a person's Correction, a Curator,
 * and two the base gives itself: a rule that derives a value from others —
 * the transliteration of a name, the parent a boundary gives — and
 * Preparation, which proposes a name that no Source supplies (ADR-0030,
 * point 19; ADR-0012, point 12). Those two are applied without a person, a
 * name marked as generated (ADR-0031, point 11).
 */
export const changeOriginKinds = [
  'source',
  'freshness-check',
  'correction',
  'curator',
  'derived',
  'preparation',
] as const;
export type ChangeOriginKind = (typeof changeOriginKinds)[number];

/**
 * The rules a derived value comes from: the transliteration of a name, the
 * parent a boundary gives, and the list of Key Places seeded from page views
 * and heritage categories (ADR-0030, points 17 and 20).
 */
export const derivedRules = ['transliteration', 'tree', 'key-places'] as const;
export type DerivedRule = (typeof derivedRules)[number];

export const changeOriginSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('source'), sourceId: identifierSchema }),
  z.strictObject({ kind: z.literal('freshness-check'), checkId: identifierSchema }),
  z.strictObject({ kind: z.literal('correction') }),
  /** `curatorId` is the person of the internal role; `null` for a decision written by a job on a Curator's behalf. */
  z.strictObject({ kind: z.literal('curator'), curatorId: identifierSchema.nullable() }),
  z.strictObject({ kind: z.literal('derived'), rule: z.enum(derivedRules) }),
  z.strictObject({ kind: z.literal('preparation') }),
]);
export type ChangeOrigin = z.infer<typeof changeOriginSchema>;

/**
 * What a change rests on (ADR-0031, point 3). No evidence, no Proposed Change.
 *
 * - A Source gives its record and the date or revision of what was read.
 * - A Freshness Check gives the address, the time, a hash of what it read and
 *   the fragment that supports the change — never a copy of the page.
 * - A Correction is referred to by its identifier only: no text and no
 *   author. When the Correction is deleted with its author's account
 *   (`ACC-6`), the identifier is cleared and the record keeps only that its
 *   origin was a Correction.
 * - A Curator may add a note.
 * - A derived value names the records it was derived from; Preparation names
 *   the version of the Dossier it prepared.
 */
export const changeEvidenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('source'),
    recordId: z.string().min(1).max(256),
    /** The filtered snapshot of the run that read the record. */
    snapshotId: identifierSchema.nullable(),
    revision: z.string().min(1).max(64).nullable(),
    upstreamDate: z.iso.date().nullable(),
    retrievedOn: z.iso.date(),
  }),
  z.strictObject({
    kind: z.literal('freshness-check'),
    address: z.url().max(2048),
    checkedAt: z.iso.datetime(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    fragment: z.string().max(2000),
  }),
  z.strictObject({ kind: z.literal('correction'), correctionId: identifierSchema.nullable() }),
  z.strictObject({ kind: z.literal('curator'), note: z.string().max(2000).nullable() }),
  z.strictObject({
    kind: z.literal('derived'),
    /** The records the value was derived from, in ascending order. */
    from: z.array(identifierSchema).max(64),
  }),
  z.strictObject({ kind: z.literal('preparation'), dossierVersion: identifierSchema.nullable() }),
]);
export type ChangeEvidence = z.infer<typeof changeEvidenceSchema>;

/** A record of a Source, by the Source and its own identifier: `way/9001` of the map, `Q42` of Wikidata. */
export const sourceRecordRefSchema = z
  .strictObject({ sourceId: identifierSchema, recordId: z.string().min(1).max(256) })
  .readonly();
export type SourceRecordRef = z.infer<typeof sourceRecordRefSchema>;

// ── Subject ─────────────────────────────────────────────────────────────────

/** The statuses in which a Place is closed. */
export const closedStatuses: readonly PlaceStatus[] = ['temporarily-closed', 'permanently-closed'];

/**
 * What a record changes (ADR-0031, point 1): an attribute from one value to
 * another, or a Place created, closed, reopened, merged or split; and what a
 * confirmation confirms (point 7).
 *
 * - `created` holds the Place as it started — the snapshot its applied
 *   records are added to. A Place the base held before its first gathering,
 *   loaded from a seed, is `adopted`: its snapshot is what it held then.
 * - `closed` and `reopened` are changes of status into or out of a closed
 *   status; any other change of status is an `attribute` change.
 * - `merged` leaves a marker on the merged Place, so that its identifier
 *   resolves to the one it was merged into, and names the records of Sources
 *   it took along; `split` names the Place split off and the records that
 *   went to it — a Place merged in before is given back its identifier.
 */
export const changeSubjectSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('attribute'),
    attribute: placeAttributeKeySchema,
    from: attributeValueSchema,
    to: attributeValueSchema,
  }),
  z.strictObject({
    kind: z.literal('created'),
    initial: z.record(placeAttributeKeySchema, attributeValueSchema),
    adopted: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('closed'), from: placeStatusSchema, to: placeStatusSchema }),
  z.strictObject({ kind: z.literal('reopened'), from: placeStatusSchema, to: placeStatusSchema }),
  z.strictObject({
    kind: z.literal('merged'),
    into: identifierSchema,
    /** The records of Sources that were the merged Place's and went with it: what a split gives back. */
    links: z.array(sourceRecordRefSchema).max(1000).optional(),
  }),
  z.strictObject({
    kind: z.literal('split'),
    off: identifierSchema,
    /** The records of Sources that went to the Place split off. */
    links: z.array(sourceRecordRefSchema).max(1000).optional(),
    /** The Place split off is one merged into this one before, given back its identifier. */
    restored: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal('confirmed'),
    attribute: placeAttributeKeySchema,
    value: attributeValueSchema,
  }),
]);
export type ChangeSubject = z.infer<typeof changeSubjectSchema>;

/**
 * The attribute a subject changes, with its two values: an `attribute`
 * change, and a `closed` or `reopened` one as the change of `status` it is;
 * `null` for any other subject.
 */
export function attributeChangeOf(subject: ChangeSubject): {
  readonly attribute: string;
  readonly from: AttributeValue;
  readonly to: AttributeValue;
} | null {
  if (subject.kind === 'attribute') return subject;
  if (subject.kind === 'closed' || subject.kind === 'reopened') {
    return { attribute: 'status', from: subject.from, to: subject.to };
  }
  return null;
}

/** The subject that changes an attribute from one value to another, `closed` and `reopened` told apart. */
export function attributeSubject(
  attribute: string,
  from: AttributeValue,
  to: AttributeValue,
): ChangeSubject {
  if (attribute === 'status') {
    const status = placeStatusSchema.safeParse(to);
    const before = placeStatusSchema.safeParse(from);
    if (status.success && before.success) {
      const closedNow = closedStatuses.includes(status.data);
      const closedBefore = closedStatuses.includes(before.data);
      if (closedNow && !closedBefore) return { kind: 'closed', from: before.data, to: status.data };
      if (closedBefore && !closedNow) {
        return { kind: 'reopened', from: before.data, to: status.data };
      }
    }
  }
  return { kind: 'attribute', attribute: placeAttributeKeySchema.parse(attribute), from, to };
}

// ── State and record ────────────────────────────────────────────────────────

/**
 * How a record ends (ADR-0031, point 1): `proposed` while a Curator has not
 * decided; `applied` when a stated rule applied it without a person — it is
 * then not reviewed (`PLC-13`); `accepted` by a Curator, as it was or edited;
 * `rejected`; `superseded` by a newer record of the same origin, or by the
 * Curator's own value.
 */
export const changeStates = ['proposed', 'applied', 'accepted', 'rejected', 'superseded'] as const;
export const changeStateSchema = z.enum(changeStates);
export type ChangeState = z.infer<typeof changeStateSchema>;

/** One change record, as the history of a Place and the queue of Proposed Changes show it. */
export const changeRecordSchema = z
  .strictObject({
    recordId: identifierSchema,
    placeId: identifierSchema,
    subject: changeSubjectSchema,
    origin: changeOriginSchema,
    evidence: changeEvidenceSchema,
    state: changeStateSchema,
    /** When the record was written. */
    createdAt: z.iso.datetime({ offset: true }),
    /** When it left `proposed`; `null` while it is proposed, and for a record applied as it was written. */
    decidedAt: z.iso.datetime({ offset: true }).nullable(),
    /** The Curator who accepted, rejected or edited it; `null` otherwise. */
    decidedBy: identifierSchema.nullable(),
    /** The record this one undoes, restoring the value before it (ADR-0031, point 5). */
    undoes: identifierSchema.nullable(),
    /** The record that superseded this one. */
    supersededBy: identifierSchema.nullable(),
    /** The run of a Source that wrote it, as the ledger numbers runs; `null` for any other writer. */
    runId: identifierSchema.nullable(),
  })
  .refine((record) => record.origin.kind === record.evidence.kind, {
    path: ['evidence'],
    error: 'The evidence is not of the kind of the origin.',
  })
  .readonly();
export type ChangeRecord = z.infer<typeof changeRecordSchema>;

/** The history of a Place: its change records in the order they were written. */
export const placeHistorySchema = z.strictObject({
  placeId: identifierSchema,
  records: z.array(changeRecordSchema),
});
export type PlaceHistory = z.infer<typeof placeHistorySchema>;

/** A Proposed Change as the queue shows it: the record, with the current value beside its evidence. */
export const proposedChangeSchema = z.strictObject({
  record: changeRecordSchema,
  /** What the attribute holds now; `null` for a subject that changes no attribute. */
  current: attributeValueSchema,
});
export type ProposedChange = z.infer<typeof proposedChangeSchema>;

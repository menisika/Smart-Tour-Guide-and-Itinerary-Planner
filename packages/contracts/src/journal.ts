/**
 * The journal: every action taken on a phone is written first to a journal in
 * the device's database and sent from there, in order, until the server has
 * acknowledged it (ADR-0017, points 1, 2, 6 and 7; `OUT-16`, `NFR-9`).
 *
 * Two rules give "no loss, no duplicates":
 *
 * - the device numbers the entries of each stream 1, 2, 3… and removes an
 *   entry only after an acknowledgement covers it;
 * - the server keeps, per device and stream, the number of the last entry it
 *   applied — its high-water mark — applies what lies above it in order, in
 *   the transaction that advances the mark, and ignores anything at or below
 *   it. Sending again is always safe.
 *
 * Whose entries these are is said by the token the batch is sent with, not by
 * a field: a Guest's identifier stays the same when the Guest registers
 * (ADR-0019, point 2), so nothing in the journal is ever rewritten. The device
 * identifier is chosen by the device, so the server reads it together with the
 * person of the token.
 *
 * No entry has a field that can hold a coordinate (`OUT-8`, `ANL-1`): the
 * envelope has none, and the payload of every type of entry is a strict
 * object of identifiers, names and whole numbers. Ratings, Corrections,
 * Visits, skips and product events travel in the same envelope as the steps
 * that build them add their types to {@link journalEntryPayloadSchemas}.
 */
import { z } from 'zod';

import {
  routeCopiedV1Schema,
  routeDeletedV1Schema,
  routeRenamedV1Schema,
  routeVersionCreatedV1Schema,
  routeVersionEditedV1Schema,
} from './saved-routes.ts';

/** The most entries one batch may carry. A starting value. */
export const MAX_JOURNAL_BATCH_ENTRIES = 100;

/**
 * A stream of the journal: entries the server applies in the order they were
 * made, independently of every other stream (ADR-0017: order is guaranteed
 * per stream, not globally). A name, with an identifier after a colon where
 * the stream is of one thing: `routes`, `outing:<id>`.
 */
export const journalStreamSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z][a-z0-9-]*(?::[A-Za-z0-9-]+)?$/, 'a name, optionally ":" and an identifier');
export type JournalStream = z.infer<typeof journalStreamSchema>;

/** The type of an entry: an area and an action, `route.renamed`. */
export const journalEntryTypeSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/, 'an area and an action, as route.renamed');

/**
 * One entry of the journal as it travels.
 *
 * The envelope is read before the payload, and the payload only by the
 * schema of its type and version: an entry of a type or a version the server
 * does not know still arrives, and is refused by itself with a stable code
 * while the rest of the batch is applied ({@link journalAcknowledgementSchema}).
 */
export const journalEnvelopeSchema = z.strictObject({
  /** The installation that wrote the entry: a UUID created once on the device. */
  deviceId: z.uuid(),
  stream: journalStreamSchema,
  /** The place of the entry in its stream on this device: 1, 2, 3… */
  sequence: z.int().min(1),
  /** What the entry records; see {@link journalEntryPayloadSchemas}. */
  type: journalEntryTypeSchema,
  /** The version of the shape of the payload (ADR-0025, point 3): never changed in place, a new shape is a new version. */
  version: z.int().min(1),
  /** The Outing the entry belongs to; `null` for one that belongs to none, as every entry about saved Routes. */
  outingId: z.uuid().nullable(),
  /** What the schema of `type` at `version` describes. */
  payload: z.record(z.string(), z.unknown()),
});
export type JournalEnvelope = z.infer<typeof journalEnvelopeSchema>;

/**
 * What a device sends to `POST /api/journal`: entries of one device, in the
 * order of their sequence numbers within each stream. Entries of several
 * streams may be interleaved. The numbers of a stream need not be consecutive:
 * the server applies, in order, those above its high-water mark.
 */
export const journalBatchSchema = z
  .strictObject({
    entries: z.array(journalEnvelopeSchema).min(1).max(MAX_JOURNAL_BATCH_ENTRIES),
  })
  .refine(
    (batch) => new Set(batch.entries.map((entry) => entry.deviceId)).size === 1,
    'A batch carries the entries of one device.',
  )
  .refine((batch) => {
    const last = new Map<string, number>();
    for (const entry of batch.entries) {
      if (entry.sequence <= (last.get(entry.stream) ?? 0)) return false;
      last.set(entry.stream, entry.sequence);
    }
    return true;
  }, 'Within a stream the sequence numbers of a batch ascend strictly.');
export type JournalBatch = z.infer<typeof journalBatchSchema>;

/**
 * Where one stream of the batch stands once the server has handled it.
 *
 * The device removes every entry of the stream numbered `appliedThrough` or
 * less. The mark only grows, so an acknowledgement that arrives late, twice or
 * out of order never removes an entry the server has not applied.
 */
export const journalStreamAcknowledgementSchema = z.strictObject({
  stream: journalStreamSchema,
  /**
   * The number of the last entry of this stream the server has applied from
   * this device, in this batch or before it; 0 when it has applied none.
   */
  appliedThrough: z.int().min(0),
  /**
   * The entry the stream stopped at, when the server refused one, and why.
   * That entry and every later one of the stream stay in the device's journal
   * and are sent again later; the other streams are not held up.
   *
   * `code` is one of {@link journalErrorCodes}, or the code the owning module
   * refused the entry with — the same code the web build's endpoint answers
   * the same action with, such as `planning.route-unknown`. It is an open
   * string, as in the error envelope, so that a client keeps reading an
   * acknowledgement with a code it does not know yet.
   */
  refused: z.strictObject({ sequence: z.int().min(1), code: z.string().min(1) }).nullable(),
});
export type JournalStreamAcknowledgement = z.infer<typeof journalStreamAcknowledgementSchema>;

/** How `POST /api/journal` answers: one item per stream of the batch. */
export const journalAcknowledgementSchema = z
  .strictObject({ streams: z.array(journalStreamAcknowledgementSchema) })
  .refine(
    (acknowledgement) =>
      new Set(acknowledgement.streams.map((item) => item.stream)).size ===
      acknowledgement.streams.length,
    'A stream is acknowledged once.',
  );
export type JournalAcknowledgement = z.infer<typeof journalAcknowledgementSchema>;

// ── The types of entry ──────────────────────────────────────────────────────

/**
 * Every type of entry the server accepts, with each version of its payload
 * still present on devices (ADR-0025, point 3). The step that builds the
 * handler of a type adds it here: Route versions with S1.2-01, their edits
 * with S1.2-02, Outings, Visits and skips with S1.6-03, product events and
 * ratings with S1.8-03, Corrections with S1.8-04.
 *
 * Every payload schema is strict and holds no field that can hold a
 * coordinate; a test of `contracts` walks each of them.
 */
export const journalEntryPayloadSchemas = {
  'route.version-created': { 1: routeVersionCreatedV1Schema },
  'route.version-edited': { 1: routeVersionEditedV1Schema },
  'route.renamed': { 1: routeRenamedV1Schema },
  'route.deleted': { 1: routeDeletedV1Schema },
  'route.copied': { 1: routeCopiedV1Schema },
} as const;

type PayloadSchemas = typeof journalEntryPayloadSchemas;
export type JournalEntryType = keyof PayloadSchemas;
type VersionOf<Type extends JournalEntryType> = keyof PayloadSchemas[Type] & number;

export const journalEntryTypes = Object.keys(journalEntryPayloadSchemas) as JournalEntryType[];

/** An entry whose type and version the server knows, with its payload read by their schema. */
export type KnownJournalEntry = {
  [Type in JournalEntryType]: {
    [Version in VersionOf<Type>]: {
      readonly type: Type;
      readonly version: Version;
      readonly payload: z.infer<PayloadSchemas[Type][Version]>;
    };
  }[VersionOf<Type>];
}[JournalEntryType];

// ── Error codes ─────────────────────────────────────────────────────────────

/**
 * The stable codes the journal intake refuses a single entry with. Each stops
 * the entry's stream at that entry, which stays in the device's journal.
 */
export const journalErrorCodes = [
  /**
   * No module of the server handles entries of this type yet — a type the
   * server does not know, or one whose handler a later step builds. A newer
   * server will apply it.
   */
  'journal.entry-kind-unhandled',
  /** The server knows the type and not this version of it. */
  'journal.entry-version-unknown',
  /**
   * The payload does not match the schema of its type and version — a field
   * that is not in it, such as a coordinate, or a value out of its bounds.
   */
  'journal.entry-invalid',
] as const;
export type JournalErrorCode = (typeof journalErrorCodes)[number];

/** What reading the payload of an entry by the schema of its type and version gives. */
export type JournalEntryReading =
  | { readonly ok: true; readonly entry: KnownJournalEntry }
  | { readonly ok: false; readonly code: JournalErrorCode };

const payloadSchemasByType: Readonly<
  Record<string, Readonly<Record<number, z.ZodType>> | undefined>
> = journalEntryPayloadSchemas;

/**
 * Reads an entry by the schema of its type and version: what the intake does
 * with each entry before it hands it to the module that owns its type. A type
 * that is not in {@link journalEntryPayloadSchemas} reads as
 * `journal.entry-kind-unhandled`; the intake answers the same for a type that
 * is here and has no handler registered yet.
 */
export function readJournalEntry(
  entry: Pick<JournalEnvelope, 'type' | 'version' | 'payload'>,
): JournalEntryReading {
  const versions = Object.hasOwn(payloadSchemasByType, entry.type)
    ? payloadSchemasByType[entry.type]
    : undefined;
  if (versions === undefined) return { ok: false, code: 'journal.entry-kind-unhandled' };

  const schema = Object.hasOwn(versions, entry.version) ? versions[entry.version] : undefined;
  if (schema === undefined) return { ok: false, code: 'journal.entry-version-unknown' };

  const payload = schema.safeParse(entry.payload);
  if (!payload.success) return { ok: false, code: 'journal.entry-invalid' };

  return {
    ok: true,
    entry: { type: entry.type, version: entry.version, payload: payload.data } as KnownJournalEntry,
  };
}

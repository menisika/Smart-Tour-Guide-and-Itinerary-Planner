import type { ErrorCode, JournalEntryType, KnownJournalEntry } from '@promenade/contracts';

import type { Transaction } from '../../platform/database/index.ts';

/**
 * The public interface of the journal module (ADR-0017, points 2, 6 and 7;
 * `OUT-16`, `NFR-9`; S1.2-01).
 *
 * The module serves `POST /api/journal`: per person, device and stream it
 * applies the entries above its high-water mark in order, in one transaction
 * with advancing the mark, and ignores anything at or below it. It applies no
 * entry itself: the module that owns a type of entry applies it, through the
 * handler it registered here when it was built — Route versions by planning
 * now, edits with S1.2-02, Outings, Visits and skips with S1.6-03, product
 * events and ratings with S1.8-03, Corrections with S1.8-04.
 */
export const JOURNAL_API = Symbol('JournalApi');

/** Where an entry came from: what a handler may need besides the entry itself. */
export interface JournalEntryContext {
  /** The person of the token the batch was sent with: a Guest or a User. */
  readonly personId: string;
  readonly deviceId: string;
  readonly stream: string;
  readonly sequence: number;
  readonly outingId: string | null;
}

/** An entry of one type, its payload read by the schema of its version. */
export type JournalEntryOf<Type extends JournalEntryType> = Extract<
  KnownJournalEntry,
  { readonly type: Type }
>;

/**
 * What a handler did with an entry: applied it, or refused it with a stable
 * code of the registry — the same code the module answers the same action
 * with elsewhere, such as `planning.route-unknown`. A refused entry stops its
 * stream there and stays in the device's journal.
 */
export type JournalEntryOutcome =
  { readonly applied: true } | { readonly applied: false; readonly code: ErrorCode };

/**
 * Applies one entry inside the intake's transaction, `tx`, which also
 * advances the high-water mark: the entry is applied exactly when the mark
 * moves past it.
 *
 * - Applying an entry again must change nothing: the mark makes that rare —
 *   an entry is handed over once per person, device and stream — but the
 *   same action can also arrive by another way, such as the web build's
 *   endpoint.
 * - A handler that refuses writes nothing first: the transaction commits the
 *   entries before it.
 * - A handler that throws rolls the whole stream back, mark included; the
 *   batch then fails and the device sends it again.
 */
export type JournalEntryHandler<Type extends JournalEntryType> = (
  tx: Transaction,
  entry: JournalEntryOf<Type>,
  context: JournalEntryContext,
) => Promise<JournalEntryOutcome>;

export interface JournalApi {
  /**
   * Makes the calling module the owner of the entries of `type`, every
   * version of it. Called once per type, from `onModuleInit` of the owner; a
   * second owner of the same type is a mistake and throws. Until a type has
   * its owner, the intake refuses its entries with
   * `journal.entry-kind-unhandled`.
   */
  registerHandler<Type extends JournalEntryType>(
    type: Type,
    handler: JournalEntryHandler<Type>,
  ): void;
}

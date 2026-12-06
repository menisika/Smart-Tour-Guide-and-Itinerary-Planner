/**
 * The device side of the journal, as an interface (ADR-0017, points 1 and 2).
 *
 * `apps/mobile/src/journal` implements it over the database of the phone, and
 * `tools/journal-suite` drives that same implementation from Node.js over a
 * file opened with `node:sqlite`, through a transport that can drop, delay and
 * cut. So the implementation imports nothing of React Native or Expo: it is
 * handed its database and its transport, and the phone's scheduler — retries
 * with back-off while the application is in the foreground — calls it.
 *
 * The database has been brought to the latest structure of the device
 * (`apps/mobile/src/storage/migrations.ts`), whose step "the journal" holds
 * the tables the implementation uses:
 *
 * - `journal_device` — one row: the identifier of the installation, created
 *   with the table, which every entry carries;
 * - `journal_stream` — per stream, the last sequence number given, kept when
 *   the entries themselves are gone;
 * - `journal_entry` — the entries not yet acknowledged.
 *
 * This file declares types only.
 */
import type {
  JournalAcknowledgement,
  JournalBatch,
  JournalEnvelope,
  JournalStream,
} from './journal.ts';

/** A value SQLite stores as it is given. */
export type JournalSqlValue = string | number | null;

/**
 * The part of a SQLite connection the journal uses. `expo-sqlite`'s
 * `SQLiteDatabase` satisfies it as it is, and so does the device's own
 * `SqlDatabase` (`apps/mobile/src/storage/sql-database.ts`), of which it is a
 * copy that a tool can use without the application.
 */
export interface JournalSqlDatabase {
  /** Runs one or more statements that take no values and return no rows. */
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: JournalSqlValue[]): Promise<unknown>;
  getFirstAsync<Row>(source: string, params: JournalSqlValue[]): Promise<Row | null>;
  getAllAsync<Row>(source: string, params: JournalSqlValue[]): Promise<Row[]>;
  /** Commits what `task` did, or rolls all of it back when `task` throws. */
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/**
 * An action to write to the journal: everything of the envelope except what
 * the journal itself gives — the device identifier and the sequence number.
 * An entry about saved Routes is `{ stream: ROUTES_JOURNAL_STREAM, outingId:
 * null, ...routeEntry }`.
 */
export interface JournalEntryDraft {
  readonly stream: JournalStream;
  readonly outingId: string | null;
  readonly type: string;
  readonly version: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

/**
 * Writes one entry at the end of its stream — sequence number one above the
 * last its stream was given — and returns it as it will travel.
 *
 * It opens no transaction of its own. Called inside the caller's
 * `withTransactionAsync`, the entry is written together with the caller's
 * rows or not at all: a saved Route is its rows and its one entry.
 */
export type AppendJournalEntry = (
  database: JournalSqlDatabase,
  draft: JournalEntryDraft,
) => Promise<JournalEnvelope>;

/**
 * How the server answered one batch:
 *
 * - `acknowledged` — the acknowledgement of `POST /api/journal`;
 * - `refused` — the error envelope: the batch as a whole was refused — the
 *   client must be updated, too many requests, no valid token — and nothing
 *   of it was applied;
 * - `unreachable` — no answer: no network, the connection was cut, the API
 *   was down. The batch may or may not have been applied.
 *
 * The transport of the phone makes the Guest before its first batch
 * (`ensureGuest`, ADR-0019, point 1) and sends the person's token with the
 * client's version; the suite's sends the token of an account of the
 * authentication emulator. It throws for nothing the network does.
 */
export type JournalTransportAnswer =
  | { readonly kind: 'acknowledged'; readonly acknowledgement: JournalAcknowledgement }
  | { readonly kind: 'refused'; readonly code: string; readonly retryAfterSeconds: number | null }
  | { readonly kind: 'unreachable' };

/** Sends one batch to `POST /api/journal`. */
export type JournalTransport = (batch: JournalBatch) => Promise<JournalTransportAnswer>;

export interface SendJournalInput {
  readonly database: JournalSqlDatabase;
  readonly transport: JournalTransport;
  /** The most entries in one batch, from 1 to `MAX_JOURNAL_BATCH_ENTRIES`; that maximum when left out. */
  readonly batchSize?: number;
  /**
   * Asked before each batch: `false` ends the pass — the application has left
   * the foreground. Every batch is sent when left out.
   */
  readonly mayContinue?: () => boolean;
}

/**
 * Why a pass ended:
 *
 * - `empty` — the journal holds nothing;
 * - `held` — every entry left is in a stream a refused entry holds;
 * - `unreachable` — a batch had no answer;
 * - `refused` — the server refused a batch as a whole;
 * - `stopped` — `mayContinue` said no.
 */
export type JournalSendOutcome = 'empty' | 'held' | 'unreachable' | 'refused' | 'stopped';

/** What one pass did. */
export interface JournalSendReport {
  readonly outcome: JournalSendOutcome;
  /** Batches sent during the pass, answered or not. */
  readonly batches: number;
  /** Entries an acknowledgement covered, removed during the pass. */
  readonly removed: number;
  /** Entries in the journal when the pass ended. */
  readonly remaining: number;
  /** The streams a refused entry holds, each with that entry and the code it was refused with. */
  readonly held: readonly {
    readonly stream: JournalStream;
    readonly sequence: number;
    readonly code: string;
  }[];
  /** With `refused`: the code of the envelope, and when to try again for `request.too-many`. */
  readonly refusal: { readonly code: string; readonly retryAfterSeconds: number | null } | null;
}

/**
 * One pass of the sender: sends batches until the journal is empty, a batch
 * has no answer or is refused as a whole, every stream left is held, or
 * `mayContinue` says no. It never waits and never retries a batch that failed;
 * the caller does, with back-off, while the application is in the foreground.
 *
 * - A batch holds, for each stream it carries, the oldest entries of that
 *   stream in the journal, in order of their sequence numbers; streams may be
 *   interleaved. A stream held by a refusal earlier in the pass is not sent
 *   again in it.
 * - On an acknowledgement it removes, per stream, every entry numbered
 *   `appliedThrough` or less, and nothing else: an acknowledgement that comes
 *   late, twice or out of order removes nothing it should not. An entry is
 *   never removed without one.
 * - On a refused entry it keeps that entry and every later one of its stream,
 *   records the code on the entry, and goes on with the other streams.
 * - Two passes never run at once over one database: the caller ensures it.
 */
export type SendJournal = (input: SendJournalInput) => Promise<JournalSendReport>;

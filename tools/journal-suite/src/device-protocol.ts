/**
 * What the suite and the process of a phone say to each other. The process
 * of a phone (`device-process.ts`) holds the journal's database and runs the
 * device's own code; the suite (`device.ts`) tells it what to do and kills it.
 */
import type { JournalEntryDraft, JournalEnvelope, JournalSendReport } from '@promenade/contracts';

/**
 * A deliberately wrong phone, with which the suite proves that it fails on
 * one loss or one duplicate:
 *
 * - `remove-on-unreachable` — the batch is removed from the journal when it
 *   had no answer, as if the server had it;
 * - `append-twice` — every action is written to the journal twice.
 */
export type DeviceFault = 'remove-on-unreachable' | 'append-twice';

/** The files of the device's own code the process runs, each as an absolute path. */
export interface DeviceModules {
  /** Exports `sendJournal`, a `SendJournal`. */
  readonly send: string;
  /** Exports `appendJournalEntry`, an `AppendJournalEntry`. */
  readonly append: string;
  /** Exports `migrate`, which brings a database to the latest structure of the device. */
  readonly migrate: string;
  /** Exports `openNodeDatabase`, the database of the device over a file, on Node.js. */
  readonly database: string;
}

export interface DeviceSettings {
  readonly databasePath: string;
  /** Where the phone sends its batches: the proxy. */
  readonly journalUrl: string;
  /** The token of the person, as `Authorization: Bearer …` carries it. */
  readonly token: string;
  /** The value of the client's version header. */
  readonly client: string;
  /** The phone's number in the script, sent to the proxy in a header of its own. */
  readonly device: number;
  /** How long the phone waits for an answer. */
  readonly timeoutMilliseconds: number;
  readonly fault: DeviceFault | null;
}

export type DeviceCommand =
  | { readonly id: number; readonly op: 'open'; readonly settings: DeviceSettings }
  | { readonly id: number; readonly op: 'append'; readonly draft: JournalEntryDraft }
  | { readonly id: number; readonly op: 'send'; readonly batchSize: number }
  | { readonly id: number; readonly op: 'inspect' };

/** What the journal of a phone holds. */
export interface JournalContents {
  readonly deviceId: string;
  /** Entries not yet acknowledged. */
  readonly entries: number;
  /** Per stream, the last sequence number given. */
  readonly streams: readonly { readonly stream: string; readonly lastSequence: number }[];
  /** The entries waiting with the code the server last refused them with. */
  readonly refused: readonly {
    readonly stream: string;
    readonly sequence: number;
    readonly code: string;
  }[];
}

export type DeviceReply =
  | { readonly id: number; readonly ok: true; readonly op: 'open'; readonly deviceId: string }
  | {
      readonly id: number;
      readonly ok: true;
      readonly op: 'append';
      readonly envelopes: readonly JournalEnvelope[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly op: 'send';
      readonly report: JournalSendReport;
      /** Answers of the API that broke its contract, as the transport read them. */
      readonly anomalies: readonly string[];
    }
  | {
      readonly id: number;
      readonly ok: true;
      readonly op: 'inspect';
      readonly contents: JournalContents;
    }
  | { readonly id: number; readonly ok: false; readonly error: string };

/** The header a phone of the suite names itself by to the proxy, which does not forward it. */
export const DEVICE_HEADER = 'x-journal-suite-device';

/** What the process sends once it has loaded the device's code and can take commands. */
export const DEVICE_READY = 'ready';

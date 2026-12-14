/**
 * The ledger of runs (ADR-0030, point 10): every run of a Source over an area
 * leaves one line — the Source and its licence, the area, how many records it
 * fetched and how many changed since the snapshot in force, how many were
 * matched and unmatched, how many requests were throttled or failed, and the
 * snapshot it produced — or, for a run that failed, why. The Curator reads it
 * in the Sources tab (S1.3-08); the snapshot in force for a Source and an
 * area is that of its last line that succeeded (`NFR-11`).
 */
import type { LicenceClass } from '@promenade/contracts';

export const SOURCE_LEDGER = Symbol('SourceLedger');

export type SourceRunState = 'succeeded' | 'failed';

/** What a run counted of the records it fetched; `null` in a line of a run that failed. */
export interface RecordCounts {
  readonly fetched: number;
  /** Not in the snapshot in force. */
  readonly added: number;
  /** In it, saying something else. */
  readonly altered: number;
  /** In it and no longer given by the Source. */
  readonly removed: number;
}

/** One line of the ledger, as a run writes it. */
export interface SourceRunEntry {
  readonly sourceId: string;
  readonly areaId: string;
  /** The name of the Source's licence (`ODbL-1.0`) and its class. */
  readonly licence: { readonly name: string; readonly class: LicenceClass };
  readonly state: SourceRunState;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly records: RecordCounts | null;
  /** Records matched to Places and left unmatched: filled by matching from S1.3-04, `null` until then. */
  readonly matched: number | null;
  readonly unmatched: number | null;
  readonly requests: {
    readonly sent: number;
    readonly throttled: number;
    readonly failed: number;
  };
  /** The filtered snapshot the run produced; `null` for a run that failed. */
  readonly snapshotId: string | null;
  /** The full copies the run kept or read: what its records were read from. */
  readonly fullCopies: readonly string[];
  /** Why the run failed; `null` when it succeeded. */
  readonly failure: string | null;
  /**
   * Why the snapshot in force before the run could not be read — gone from
   * the bucket, or not a document of records — so that the run fetched in
   * full and counted every record as added; `null` when it was read, or when
   * there was none.
   */
  readonly previousUnreadable: string | null;
}

/** A line of the ledger as it is kept: the entry with the number it was given. */
export interface SourceRunLine extends SourceRunEntry {
  readonly runId: string;
}

export interface SourceLedger {
  /** Adds a line and answers it with its number. */
  record(entry: SourceRunEntry): Promise<SourceRunLine>;

  /** The last line of a Source and an area that succeeded: whose snapshot is in force. */
  lastSucceeded(sourceId: string, areaId: string): Promise<SourceRunLine | null>;

  /**
   * Fills the records a line's run matched to Places and left unmatched
   * (S1.3-04): matching runs after the line is written. A line holds them
   * once; a line that holds them already, or that failed, is left as it is.
   */
  recordMatching(
    runId: string,
    counts: { readonly matched: number; readonly unmatched: number },
  ): Promise<void>;

  /** The lines of a Source, the newest first; of every Source when it is left out. */
  lines(query?: {
    readonly sourceId?: string;
    readonly areaId?: string;
    readonly limit?: number;
  }): Promise<readonly SourceRunLine[]>;
}

/** The records a line counts as changed: added, altered and removed together. */
export function changedOf(counts: RecordCounts): number {
  return counts.added + counts.altered + counts.removed;
}

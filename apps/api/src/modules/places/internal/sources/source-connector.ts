/**
 * The connector framework of the Sources (S1.3-03; ADR-0030, points 5, 6, 10;
 * ADR-0011, points 1, 2, 10, 11): one connector per Source, each fetching
 * what its Source holds for an area and handing back typed records, every
 * one of them with its Source, its licence and the reference needed to fetch
 * it again.
 *
 * A connector only fetches. What a run of it leaves behind — the filtered
 * snapshot of its records in the private bucket, one line in the ledger of
 * runs, and the snapshot in force when the Source fails — is the work of the
 * runner (`source-runs.ts`), the same for every Source. The Sources of
 * popularity observe the Places of a city through a port of their own
 * (`popularity/popularity-source.ts`) and go through the same runner.
 */
import type { Boundary } from '@promenade/contracts';

import type { SourceLicence, SourceRecord } from './source-records.ts';
import type { SourceSnapshot } from './source-snapshots.ts';

export {
  ATTRIBUTION_SHARE_ALIKE,
  OPEN_DATABASE_LICENCE,
  PUBLIC_DOMAIN_DEDICATION,
  type RetrievalReference,
  type SourceLicence,
  type SourceRecordBase,
} from './source-records.ts';

/**
 * Where a connector looks: the country, a region or a city — an area of data
 * (`PLC-8`), named in the ledger by its identifier and bounded in degrees.
 */
export interface SourceArea {
  /** What the ledger names: a region, a city or an area of the base. */
  readonly areaId: string;
  readonly boundary: Boundary;
}

/** How many requests a connector sent to its Source, for the ledger. */
export interface RequestTally {
  readonly sent: number;
  /** Answered "wait" — 429, 503, Wikimedia's maxlag — and sent again after the wait. */
  readonly throttled: number;
  /** That ended in an error, a time-out or an answer that is not a success. */
  readonly failed: number;
}

export const NO_REQUESTS: RequestTally = { sent: 0, throttled: 0, failed: 0 };

/** What a connector is handed with the area. */
export interface FetchContext<Record extends SourceRecord> {
  /**
   * The records of the snapshot in force for this Source and area, or `null`
   * when there is none: a connector that can tell what did not change — by
   * the revision of a Wikidata item — reuses them instead of asking again.
   */
  readonly previous: readonly Record[] | null;
  /** The moment the run started. */
  readonly now: Date;
  /** Aborted when the run is out of time: a connector stops asking. */
  readonly signal: AbortSignal;
}

/** What a connector fetched. */
export interface ConnectorFetch<Record extends SourceRecord> {
  /** The records, in any order: the runner orders them by identifier. */
  readonly records: readonly Record[];
  /**
   * The full copies kept of what cannot be fetched again identically — the
   * dated extract of the map, which its Source takes down within days, the
   * weekly file of QRank. Empty for a Source whose records carry a revision.
   */
  readonly fullCopies: readonly SourceSnapshot[];
  /** Where the records were read, as the filtered snapshot records it: an address, or `derived:<snapshot>`. */
  readonly address: string;
  /** The day the Source says what was read is of, when it says. */
  readonly upstreamDate: string | null;
}

/** A connector: one per Source. */
export interface SourceConnector<Record extends SourceRecord = SourceRecord> {
  /** As the ledger, the snapshots and the records name it: lower-case words joined by hyphens. */
  readonly sourceId: string;
  readonly licence: SourceLicence;
  /** Fetches what the Source holds for the area. Throws when the Source cannot be read. */
  fetch(area: SourceArea, context: FetchContext<Record>): Promise<ConnectorFetch<Record>>;
}

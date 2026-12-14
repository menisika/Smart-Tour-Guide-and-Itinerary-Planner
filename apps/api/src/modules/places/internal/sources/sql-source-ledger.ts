import type { LicenceClass } from '@promenade/contracts';

import { type Queryable, sql } from '../../../../platform/database/index.ts';
import type {
  SourceLedger,
  SourceRunEntry,
  SourceRunLine,
  SourceRunState,
} from './source-ledger.ts';

interface LineRow {
  readonly run_id: string;
  readonly source_id: string;
  readonly area_id: string;
  readonly licence: string;
  readonly licence_class: string;
  readonly state: string;
  readonly started_at: Date;
  readonly finished_at: Date;
  readonly records_fetched: number | null;
  readonly records_added: number | null;
  readonly records_altered: number | null;
  readonly records_removed: number | null;
  readonly records_matched: number | null;
  readonly records_unmatched: number | null;
  readonly requests_sent: number;
  readonly requests_throttled: number;
  readonly requests_failed: number;
  readonly snapshot_id: string | null;
  readonly full_copies: string[];
  readonly failure: string | null;
  readonly previous_unreadable: string | null;
}

/** The longest reason of a failure the ledger keeps. */
const FAILURE_LIMIT = 2048;

function lineOf(row: LineRow): SourceRunLine {
  return {
    runId: row.run_id,
    sourceId: row.source_id,
    areaId: row.area_id,
    licence: {
      name: row.licence,
      class: (row.licence_class === 'restricted' ? 'restricted' : 'open') satisfies LicenceClass,
    },
    state: row.state as SourceRunState,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    records:
      row.records_fetched === null
        ? null
        : {
            fetched: row.records_fetched,
            added: row.records_added ?? 0,
            altered: row.records_altered ?? 0,
            removed: row.records_removed ?? 0,
          },
    matched: row.records_matched,
    unmatched: row.records_unmatched,
    requests: {
      sent: row.requests_sent,
      throttled: row.requests_throttled,
      failed: row.requests_failed,
    },
    snapshotId: row.snapshot_id,
    fullCopies: row.full_copies,
    failure: row.failure,
    previousUnreadable: row.previous_unreadable,
  };
}

/**
 * The ledger of runs in `places.source_run` (ADR-0030, point 10). Statements
 * go through the `Queryable` it is given, so that inside a unit of work they
 * join its transaction.
 */
export class SqlSourceLedger implements SourceLedger {
  constructor(private readonly database: Queryable) {}

  async record(entry: SourceRunEntry): Promise<SourceRunLine> {
    const failure = entry.failure === null ? null : entry.failure.slice(0, FAILURE_LIMIT);
    const previousUnreadable =
      entry.previousUnreadable === null ? null : entry.previousUnreadable.slice(0, FAILURE_LIMIT);
    const { rows } = await this.database.query<LineRow>(sql`
      INSERT INTO places.source_run
        (source_id, area_id, licence, licence_class, state, started_at, finished_at,
         records_fetched, records_added, records_altered, records_removed,
         records_matched, records_unmatched, requests_sent, requests_throttled, requests_failed,
         snapshot_id, full_copies, failure, previous_unreadable)
      VALUES (${entry.sourceId}, ${entry.areaId}, ${entry.licence.name}, ${entry.licence.class},
        ${entry.state}, ${entry.startedAt}, ${entry.finishedAt},
        ${entry.records?.fetched ?? null}, ${entry.records?.added ?? null},
        ${entry.records?.altered ?? null}, ${entry.records?.removed ?? null},
        ${entry.matched}, ${entry.unmatched}, ${entry.requests.sent}, ${entry.requests.throttled},
        ${entry.requests.failed}, ${entry.snapshotId}, ${[...entry.fullCopies]}::text[], ${failure},
        ${previousUnreadable})
      RETURNING run_id::text AS run_id, source_id, area_id, licence, licence_class, state, started_at,
        finished_at, records_fetched, records_added, records_altered, records_removed,
        records_matched, records_unmatched, requests_sent, requests_throttled, requests_failed,
        snapshot_id, full_copies, failure, previous_unreadable`);
    const [row] = rows;
    if (row === undefined) throw new Error('The line of the ledger was not written.');
    return lineOf(row);
  }

  async recordMatching(
    runId: string,
    counts: { readonly matched: number; readonly unmatched: number },
  ): Promise<void> {
    await this.database.query(sql`
      UPDATE places.source_run
         SET records_matched = ${counts.matched}, records_unmatched = ${counts.unmatched}
       WHERE run_id = ${runId}::bigint
         AND state = 'succeeded'
         AND records_matched IS NULL
         AND records_unmatched IS NULL
    `);
  }

  async lastSucceeded(sourceId: string, areaId: string): Promise<SourceRunLine | null> {
    const { rows } = await this.database.query<LineRow>(sql`
      SELECT run_id::text AS run_id, source_id, area_id, licence, licence_class, state, started_at,
        finished_at, records_fetched, records_added, records_altered, records_removed,
        records_matched, records_unmatched, requests_sent, requests_throttled, requests_failed,
        snapshot_id, full_copies, failure, previous_unreadable
      FROM places.source_run
      WHERE source_id = ${sourceId} AND area_id = ${areaId} AND state = 'succeeded'
      ORDER BY finished_at DESC, run_id DESC
      LIMIT 1`);
    return rows[0] === undefined ? null : lineOf(rows[0]);
  }

  async lines(
    query: { readonly sourceId?: string; readonly areaId?: string; readonly limit?: number } = {},
  ): Promise<readonly SourceRunLine[]> {
    const { rows } = await this.database.query<LineRow>(sql`
      SELECT run_id::text AS run_id, source_id, area_id, licence, licence_class, state, started_at,
        finished_at, records_fetched, records_added, records_altered, records_removed,
        records_matched, records_unmatched, requests_sent, requests_throttled, requests_failed,
        snapshot_id, full_copies, failure, previous_unreadable
      FROM places.source_run
      WHERE (${query.sourceId ?? null}::text IS NULL OR source_id = ${query.sourceId ?? null})
        AND (${query.areaId ?? null}::text IS NULL OR area_id = ${query.areaId ?? null})
      ORDER BY finished_at DESC, run_id DESC
      LIMIT ${query.limit ?? 100}`);
    return rows.map(lineOf);
  }
}

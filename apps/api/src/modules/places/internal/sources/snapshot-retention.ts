import { type Queryable, sql } from '../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../ports/object-store/index.ts';

export const SNAPSHOT_RETENTION = Symbol('SnapshotRetention');

/**
 * The retention rule of the snapshots of Sources (ADR-0030, point 5): old
 * snapshots are removed, and none that anything still holds.
 */
export interface SnapshotRetention {
  /**
   * Removes the kept snapshots a Source's runs produced or read that nothing
   * holds any more, and answers their identifiers. Held, and kept, are:
   *
   * - the snapshots of the last `keepRuns` runs of the Source that succeeded
   *   over each area, with the full copies they read — the one in force among
   *   them (`NFR-11`);
   * - every snapshot a city version names, among its inputs or among the
   *   Sources of its popularity: a kept version can always be built again;
   * - every snapshot a city records as its input.
   *
   * A snapshot no line of the ledger names — a seed, a file of a run before
   * the ledger — is not the rule's to remove. The object leaves the private
   * bucket; the record stays, marked, so that what names it still reads.
   */
  removeOld(sourceId: string, keepRuns: number): Promise<readonly string[]>;
}

interface CandidateRow {
  readonly snapshot_id: string;
  readonly bucket: string;
  readonly object_key: string;
}

/** The rule over `places.source_snapshot`, the ledger, the city versions and the private bucket. */
export class SqlSnapshotRetention implements SnapshotRetention {
  constructor(
    private readonly database: Queryable,
    private readonly objects: Pick<ObjectStore, 'delete'>,
  ) {}

  async removeOld(sourceId: string, keepRuns: number): Promise<readonly string[]> {
    if (!Number.isSafeInteger(keepRuns) || keepRuns < 1) {
      throw new RangeError(`At least the run in force is kept; got ${String(keepRuns)} runs.`);
    }
    const { rows } = await this.database.query<CandidateRow>(sql`
      WITH run AS (
             SELECT snapshot_id, full_copies, state,
                    row_number() OVER (
                      PARTITION BY area_id, state ORDER BY finished_at DESC, run_id DESC
                    ) AS position
             FROM places.source_run
             WHERE source_id = ${sourceId}),
           named AS (
             SELECT snapshot_id FROM run WHERE snapshot_id IS NOT NULL
             UNION SELECT unnest(full_copies) FROM run),
           held AS (
             SELECT snapshot_id FROM run WHERE state = 'succeeded' AND position <= ${keepRuns}
             UNION SELECT unnest(full_copies) FROM run
               WHERE state = 'succeeded' AND position <= ${keepRuns}
             UNION SELECT snapshot_id FROM places.city_input
             UNION SELECT jsonb_array_elements(manifest -> 'inputs') ->> 'snapshotId'
               FROM places.city_version
               WHERE removed_at IS NULL
             UNION SELECT jsonb_array_elements(manifest -> 'popularity' -> 'sources') ->> 'snapshotId'
               FROM places.city_version
               WHERE jsonb_typeof(manifest -> 'popularity') = 'object' AND removed_at IS NULL)
      SELECT s.snapshot_id, s.bucket, s.object_key
      FROM places.source_snapshot s
      WHERE s.snapshot_id IN (SELECT snapshot_id FROM named)
        AND s.snapshot_id NOT IN (SELECT snapshot_id FROM held WHERE snapshot_id IS NOT NULL)
        AND s.sha256 IS NOT NULL AND s.removed_at IS NULL
      ORDER BY s.fetched_at, s.snapshot_id`);

    const removed: string[] = [];
    for (const row of rows) {
      if (row.bucket !== 'private') continue;
      await this.objects.delete({ bucket: 'private', key: row.object_key });
      await this.database.query(sql`
        UPDATE places.source_snapshot SET removed_at = now()
        WHERE snapshot_id = ${row.snapshot_id} AND removed_at IS NULL`);
      removed.push(row.snapshot_id);
    }
    return removed;
  }
}

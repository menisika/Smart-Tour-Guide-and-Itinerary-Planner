import type { HeldRunState } from '@promenade/contracts';

import { type Queryable, sql, type Transaction } from '../../../../platform/database/index.ts';
import type { GatherRead } from './gather-read.ts';
import type { RunVerdict, RunWould } from './run-tally.ts';

/** A row of `places.held_run`, as the module reads it. */
export interface HeldRunRow {
  readonly heldRunId: string;
  readonly regionId: string;
  readonly checkId: string | null;
  readonly read: Exclude<GatherRead, 'none'>;
  readonly sourceRunIds: readonly string[];
  readonly state: HeldRunState;
  readonly heldAt: Date;
  readonly decidedAt: Date | null;
  readonly decidedBy: string | null;
  readonly releasedAt: Date | null;
  readonly closures: number;
  readonly closureLimit: number;
  readonly area: {
    readonly areaId: string;
    readonly places: number;
    readonly changed: number;
    readonly perMille: number;
  } | null;
  readonly shareLimitPerMille: number;
  readonly shareMinimumPlaces: number;
  readonly over: { readonly closures: boolean; readonly share: boolean };
  readonly would: RunWould;
  readonly notificationId: string | null;
}

interface Row {
  held_run_id: string;
  region_id: string;
  check_id: string | null;
  read: HeldRunRow['read'];
  source_run_ids: string[];
  state: HeldRunState;
  held_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
  released_at: Date | null;
  closures: number;
  closure_limit: number;
  area_id: string | null;
  area_places: number | null;
  area_changed: number | null;
  area_per_mille: number | null;
  share_limit_per_mille: number;
  share_minimum_places: number;
  over_closures: boolean;
  over_share: boolean;
  would: RunWould;
  notification_id: string | null;
}

function rowOf(row: Row): HeldRunRow {
  return {
    heldRunId: row.held_run_id,
    regionId: row.region_id,
    checkId: row.check_id,
    read: row.read,
    sourceRunIds: row.source_run_ids,
    state: row.state,
    heldAt: row.held_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
    releasedAt: row.released_at,
    closures: row.closures,
    closureLimit: row.closure_limit,
    area:
      row.area_id === null
        ? null
        : {
            areaId: row.area_id,
            places: row.area_places ?? 0,
            changed: row.area_changed ?? 0,
            perMille: row.area_per_mille ?? 0,
          },
    shareLimitPerMille: row.share_limit_per_mille,
    shareMinimumPlaces: row.share_minimum_places,
    over: { closures: row.over_closures, share: row.over_share },
    would: row.would,
    notificationId: row.notification_id,
  };
}

/** The identifier of a held run as the table keys it; `null` for one that cannot be. */
function keyOf(heldRunId: string): string | null {
  return /^[1-9][0-9]{0,17}$/.test(heldRunId) ? heldRunId : null;
}

/**
 * The runs held for a Curator (`places.held_run`; ADR-0031, point 12): what a
 * run that would have changed too much would have done, and where it stands.
 * A run is held, then released — its changes applied by a job —, discarded,
 * or superseded by a later run over the same country. Every instant is the
 * caller's.
 */
export class HeldRunStore {
  constructor(private readonly database: Queryable) {}

  /**
   * Holds a run: its row, and every earlier run of the country still held is
   * superseded by it — the Sources now say what this one read.
   */
  async hold(
    tx: Transaction,
    run: {
      readonly regionId: string;
      readonly checkId: string | null;
      readonly read: HeldRunRow['read'];
      readonly sourceRunIds: readonly string[];
      readonly heldAt: Date;
      readonly verdict: RunVerdict;
    },
  ): Promise<string> {
    const { verdict } = run;
    const added = await tx.query<{ held_run_id: string }>(sql`
      insert into places.held_run
        (region_id, check_id, read, source_run_ids, held_at, closures, closure_limit,
         area_id, area_places, area_changed, area_per_mille, share_limit_per_mille,
         share_minimum_places, over_closures, over_share, would)
      values (
        ${run.regionId}, ${run.checkId}, ${run.read}, ${[...run.sourceRunIds]}::bigint[],
        ${run.heldAt}, ${verdict.closures}, ${verdict.limits.closures},
        ${verdict.area?.areaId ?? null}, ${verdict.area?.places ?? null},
        ${verdict.area?.changed ?? null}, ${verdict.area?.perMille ?? null},
        ${verdict.limits.areaShare.perMille}, ${verdict.limits.areaShare.minimumPlaces},
        ${verdict.over.closures}, ${verdict.over.share}, ${JSON.stringify(verdict.would)}::jsonb
      )
      returning held_run_id::text as held_run_id
    `);
    const id = added.rows[0]?.held_run_id;
    if (id === undefined) throw new Error('The held run was not written.');
    await this.supersede(tx, run.regionId, id);
    return id;
  }

  /** The alert of a held run, as the outbox numbers it. */
  async alerted(tx: Transaction, heldRunId: string, notificationId: string): Promise<void> {
    await tx.query(sql`
      update places.held_run set notification_id = ${notificationId}
       where held_run_id = ${heldRunId}::bigint
    `);
  }

  /**
   * Every run of the country still held, but the one given, is superseded: a
   * later run passed or was held, and carries what its Sources say now.
   */
  async supersede(tx: Transaction, regionId: string, exceptId: string | null): Promise<void> {
    await tx.query(sql`
      update places.held_run
         set state = 'superseded'
       where region_id = ${regionId}
         and state = 'held'
         and (${exceptId}::bigint is null or held_run_id <> ${exceptId}::bigint)
    `);
  }

  async find(heldRunId: string, on: Queryable = this.database): Promise<HeldRunRow | null> {
    const key = keyOf(heldRunId);
    if (key === null) return null;
    const found = await on.query<Row>(sql`
      select held_run_id::text as held_run_id, region_id, check_id, read,
             source_run_ids::text[] as source_run_ids, state, held_at, decided_at, decided_by,
             released_at, closures, closure_limit, area_id, area_places, area_changed,
             area_per_mille, share_limit_per_mille, share_minimum_places, over_closures,
             over_share, would, notification_id
        from places.held_run where held_run_id = ${key}::bigint
    `);
    const [row] = found.rows;
    return row === undefined ? null : rowOf(row);
  }

  /** The row of a held run, taken for update until the unit of work ends. */
  async take(tx: Transaction, heldRunId: string): Promise<HeldRunRow | null> {
    const key = keyOf(heldRunId);
    if (key === null) return null;
    const found = await tx.query<Row>(sql`
      select held_run_id::text as held_run_id, region_id, check_id, read,
             source_run_ids::text[] as source_run_ids, state, held_at, decided_at, decided_by,
             released_at, closures, closure_limit, area_id, area_places, area_changed,
             area_per_mille, share_limit_per_mille, share_minimum_places, over_closures,
             over_share, would, notification_id
        from places.held_run where held_run_id = ${key}::bigint for update
    `);
    const [row] = found.rows;
    return row === undefined ? null : rowOf(row);
  }

  /** The last run held over a country, in any state; `null` when none was. */
  async latestOf(regionId: string, on: Queryable = this.database): Promise<string | null> {
    const found = await on.query<{ held_run_id: string }>(sql`
      select held_run_id::text as held_run_id from places.held_run
       where region_id = ${regionId}
       order by held_run_id desc limit 1
    `);
    return found.rows[0]?.held_run_id ?? null;
  }

  /** A Curator's decision: released — its job applies it — or discarded. */
  async decide(
    tx: Transaction,
    heldRunId: string,
    state: 'releasing' | 'discarded',
    curatorId: string | null,
    now: Date,
  ): Promise<void> {
    await tx.query(sql`
      update places.held_run
         set state = ${state}, decided_at = ${now}, decided_by = ${curatorId}
       where held_run_id = ${heldRunId}::bigint
    `);
  }

  /** The job applied a released run. */
  async released(tx: Transaction, heldRunId: string, now: Date): Promise<void> {
    await tx.query(sql`
      update places.held_run set state = 'released', released_at = ${now}
       where held_run_id = ${heldRunId}::bigint
    `);
  }

  /** The runs in these states, the latest first. */
  async inStates(
    states: readonly HeldRunState[],
    on: Queryable = this.database,
  ): Promise<readonly HeldRunRow[]> {
    const found = await on.query<Row>(sql`
      select held_run_id::text as held_run_id, region_id, check_id, read,
             source_run_ids::text[] as source_run_ids, state, held_at, decided_at, decided_by,
             released_at, closures, closure_limit, area_id, area_places, area_changed,
             area_per_mille, share_limit_per_mille, share_minimum_places, over_closures,
             over_share, would, notification_id
        from places.held_run
       where state = any(${[...states]}::text[])
       order by held_run_id desc
    `);
    return found.rows.map(rowOf);
  }
}

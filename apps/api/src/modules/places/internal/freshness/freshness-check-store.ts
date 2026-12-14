import { Database, type Queryable, sql } from '../../../../platform/database/index.ts';
import type { FreshnessCheck } from '../../places.api.ts';

interface CheckRow {
  check_id: string;
  every_days: number;
  enabled: boolean;
  next_run_at: Date;
  last_launched_at: Date | null;
  last_launch_id: string | null;
  last_run_at: Date | null;
  last_outcome: FreshnessCheck['lastOutcome'];
  last_failure: string | null;
}

function checkOf(row: CheckRow): FreshnessCheck {
  return {
    checkId: row.check_id,
    everyDays: row.every_days,
    enabled: row.enabled,
    nextRunAt: row.next_run_at,
    lastLaunchedAt: row.last_launched_at,
    lastLaunchId: row.last_launch_id,
    lastRunAt: row.last_run_at,
    lastOutcome: row.last_outcome,
    lastFailure: row.last_failure,
  };
}

/** A check that failed is due again this many days after it ran, sooner than its interval would. */
export const RETRY_AFTER_FAILURE_DAYS = 1;

function clipped(failure: string): string {
  return failure.length <= 2000 ? failure : `${failure.slice(0, 1999)}…`;
}

/**
 * The table of Freshness Checks (`places.freshness_check`; ADR-0031,
 * point 15): what, how often, last run, next run, on or off. Every instant is
 * the caller's clock, never the database's, so that a test moves time.
 */
export class FreshnessCheckStore {
  constructor(private readonly database: Pick<Database, 'query'>) {}

  /** The checks that are on and due at `now`, by identifier: what the tick asks at every hour. */
  async due(now: Date): Promise<readonly FreshnessCheck[]> {
    const found = await this.database.query<CheckRow>(sql`
      select check_id, every_days, enabled, next_run_at, last_launched_at,
             last_launch_id::text as last_launch_id, last_run_at, last_outcome, last_failure
        from places.freshness_check
       where enabled and next_run_at <= ${now}
       order by check_id
    `);
    return found.rows.map(checkOf);
  }

  async all(on: Queryable = this.database): Promise<readonly FreshnessCheck[]> {
    const found = await on.query<CheckRow>(sql`
      select check_id, every_days, enabled, next_run_at, last_launched_at,
             last_launch_id::text as last_launch_id, last_run_at, last_outcome, last_failure
        from places.freshness_check
       order by check_id
    `);
    return found.rows.map(checkOf);
  }

  /**
   * A Curator switches a check on or off, or changes how often it runs
   * (ADR-0031, point 15; S1.3-08), in the caller's transaction: the row as it
   * was and as it is, or `null` for a check the table does not hold. A check
   * switched off keeps its next run, and runs at the first tick after it is
   * switched on again, if that is past. When the interval changes, the next
   * run is one new interval after the last launch; a check never launched
   * keeps its next run, brought forward to one interval from now if that is
   * sooner.
   */
  async change(
    on: Queryable,
    checkId: string,
    change: { readonly enabled?: boolean; readonly everyDays?: number },
    now: Date,
  ): Promise<{ readonly before: FreshnessCheck; readonly after: FreshnessCheck } | null> {
    const before = await on.query<CheckRow>(sql`
      select check_id, every_days, enabled, next_run_at, last_launched_at,
             last_launch_id::text as last_launch_id, last_run_at, last_outcome, last_failure
        from places.freshness_check
       where check_id = ${checkId}
         for update
    `);
    const [held] = before.rows;
    if (held === undefined) return null;
    const enabled = change.enabled ?? held.enabled;
    const everyDays = change.everyDays ?? held.every_days;
    const after = await on.query<CheckRow>(sql`
      update places.freshness_check
         set enabled = ${enabled},
             every_days = ${everyDays}::integer,
             next_run_at = case
               when ${everyDays}::integer = every_days then next_run_at
               when last_launched_at is not null
                 then last_launched_at + make_interval(days => ${everyDays}::integer)
               else least(next_run_at,
                          ${now}::timestamptz + make_interval(days => ${everyDays}::integer))
             end
       where check_id = ${checkId}
       returning check_id, every_days, enabled, next_run_at, last_launched_at,
                 last_launch_id::text as last_launch_id, last_run_at, last_outcome, last_failure
    `);
    const [row] = after.rows;
    return row === undefined ? null : { before: checkOf(held), after: checkOf(row) };
  }

  /** The check's job was launched: its next run is one interval from now, so it runs once in each. */
  async launched(checkId: string, launchId: string, now: Date): Promise<void> {
    await this.database.query(sql`
      update places.freshness_check
         set last_launched_at = ${now},
             last_launch_id = ${launchId}::uuid,
             next_run_at = ${now}::timestamptz + make_interval(days => every_days)
       where check_id = ${checkId}
    `);
  }

  /** The check's job could not be launched: it stays due, and the next tick launches it. */
  async launchFailed(checkId: string, failure: string): Promise<void> {
    await this.database.query(sql`
      update places.freshness_check
         set last_outcome = 'launch-failed', last_failure = ${clipped(failure)}
       where check_id = ${checkId}
    `);
  }

  /**
   * The check ran: when it failed — a Source did not answer, and its last
   * snapshot stays in force (`NFR-11`) — it is due again a day later.
   */
  async ran(
    checkId: string,
    outcome:
      { readonly state: 'succeeded' } | { readonly state: 'failed'; readonly failure: string },
    now: Date,
  ): Promise<void> {
    const failure = outcome.state === 'failed' ? clipped(outcome.failure) : null;
    await this.database.query(sql`
      update places.freshness_check
         set last_run_at = ${now},
             last_outcome = ${outcome.state},
             last_failure = ${failure},
             next_run_at = case
               when ${outcome.state} = 'failed'
                 then least(next_run_at,
                            ${now}::timestamptz + make_interval(days => ${RETRY_AFTER_FAILURE_DAYS}))
               else next_run_at
             end
       where check_id = ${checkId}
    `);
  }
}

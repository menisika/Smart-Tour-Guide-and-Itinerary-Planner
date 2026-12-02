import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type RequestLimit } from '../config/app-config.ts';
import { Database, sql, type Transaction } from '../database/index.ts';
import type { RequestCaller } from '../http/index.ts';
import { type Clock, RATE_LIMIT_CLOCK } from './clock.ts';
import {
  type CostlyRequestClass,
  costlyRequestClasses,
  type CostlyRequests,
} from './costly-requests.ts';
import { limitKeyOf } from './limit-key.ts';
import { RateLimitRefusals } from './refusals.ts';
import { configuredLimits, type LimitId, type RateLimitSettings } from './request-limits.ts';

/** How many ended windows one request removes at most. */
const SWEPT_ROWS = 100;

interface CountRow {
  requests: number;
  max_requests: number;
  window_seconds: number;
  /** The start of the window in seconds since the epoch; text, as the driver gives a `bigint`. */
  window_epoch: string;
  retry_after_seconds: number;
}

/**
 * The count of costly requests in `platform.costly_request_count` (ADR-0028,
 * point 3; S1.1-07).
 *
 * **A fixed window.** Time is cut into windows of the limit's
 * `window_seconds`, aligned to the epoch; a caller has one row per class and
 * window, and may make `max_requests` in each. A refusal says how long the
 * window still lasts.
 *
 * **Exact, in the caller's transaction.** One statement inserts the row or
 * adds one to it and returns the new count. The row stays locked until the
 * transaction ends, so concurrent requests of one caller count one after
 * another, each seeing what the one before it committed; a transaction that
 * is rolled back takes its count with it. The request that brings the count
 * over the limit is refused, and its unit of work can then only be rolled
 * back.
 *
 * **The limit is read where it is used.** The same statement reads the row of
 * `platform.rate_limit` for the class, or falls back to the configuration, so
 * a limit an Administrator changed holds from the next request on.
 *
 * **Ended windows do not pile up.** The first request a caller counts in a
 * window removes the caller's earlier windows of the class and, of any
 * caller, windows that began longer ago than the longest window lasts — a
 * bounded number, skipping rows another transaction holds. No job and no
 * timer does it (ADR-0024).
 *
 * The time is the clock of the process, so that tests can move it; windows
 * are far longer than any difference between the clocks of two instances.
 */
@Injectable()
export class DatabaseCostlyRequests implements CostlyRequests {
  private readonly configured: Readonly<Record<LimitId, RequestLimit>>;
  /** No window of the configuration lasts longer than this many seconds. */
  private readonly longestConfiguredWindow: number;

  constructor(
    @Inject(APP_CONFIG) config: RateLimitSettings,
    private readonly database: Database,
    private readonly refusals: RateLimitRefusals,
    @Inject(RATE_LIMIT_CLOCK) private readonly clock: Clock,
  ) {
    this.configured = configuredLimits(config);
    this.longestConfiguredWindow = Math.max(
      ...costlyRequestClasses.map((requestClass) => this.configured[requestClass].windowSeconds),
    );
  }

  async check(requestClass: CostlyRequestClass, caller: RequestCaller): Promise<void> {
    const key = limitKeyOf(caller);
    const configured = this.configured[requestClass];
    const nowSeconds = Math.floor(this.clock() / 1000);

    const { rows } = await this.database.query<CountRow>(sql`
      with lim as (
        select
          coalesce(changed.max_requests, ${configured.maxRequests}::integer) as max_requests,
          coalesce(changed.window_seconds, ${configured.windowSeconds}::integer) as window_seconds
        from (select 1) as one
        left join platform.rate_limit as changed on changed.limit_id = ${requestClass}::text
      ),
      win as (
        select
          max_requests,
          window_seconds,
          (${nowSeconds}::bigint / window_seconds) * window_seconds as window_epoch
        from lim
      )
      select
        coalesce(kept.requests, 0) as requests,
        win.max_requests,
        win.window_seconds,
        win.window_epoch::text as window_epoch,
        (win.window_epoch + win.window_seconds - ${nowSeconds}::bigint)::integer as retry_after_seconds
      from win
      left join platform.costly_request_count as kept
        on kept.limit_id = ${requestClass}::text
        and kept.key_kind = ${key.kind}::text
        and kept.key_value = ${key.value}::text
        and kept.window_start = to_timestamp(win.window_epoch)
    `);

    const row = only(rows);
    if (row.requests >= row.max_requests) throw this.refusal(requestClass, key.kind, row);
  }

  async count(
    tx: Transaction,
    requestClass: CostlyRequestClass,
    caller: RequestCaller,
  ): Promise<void> {
    const key = limitKeyOf(caller);
    const configured = this.configured[requestClass];
    const nowSeconds = Math.floor(this.clock() / 1000);

    const { rows } = await tx.query<CountRow>(sql`
      with lim as (
        select
          coalesce(changed.max_requests, ${configured.maxRequests}::integer) as max_requests,
          coalesce(changed.window_seconds, ${configured.windowSeconds}::integer) as window_seconds
        from (select 1) as one
        left join platform.rate_limit as changed on changed.limit_id = ${requestClass}::text
      ),
      win as (
        select
          max_requests,
          window_seconds,
          (${nowSeconds}::bigint / window_seconds) * window_seconds as window_epoch
        from lim
      ),
      counted as (
        insert into platform.costly_request_count as kept
          (limit_id, key_kind, key_value, window_start, requests)
        select
          ${requestClass}::text, ${key.kind}::text, ${key.value}::text, to_timestamp(window_epoch), 1
        from win
        on conflict (limit_id, key_kind, key_value, window_start)
        do update set requests = kept.requests + 1
        returning requests
      )
      select
        counted.requests,
        win.max_requests,
        win.window_seconds,
        win.window_epoch::text as window_epoch,
        (win.window_epoch + win.window_seconds - ${nowSeconds}::bigint)::integer as retry_after_seconds
      from counted
      cross join win
    `);

    const row = only(rows);
    if (row.requests > row.max_requests) {
      const refusal = this.refusal(requestClass, key.kind, row);
      // The count of a refused request must not stay, whatever the caller does with the error.
      tx.rollbackOnly(refusal);
      throw refusal;
    }

    // Only the first request of a window can have ended windows of its caller to remove.
    if (row.requests > 1) return;

    // The caller's own: nothing else can hold them, since every transaction
    // of this caller waits for the row counted above.
    await tx.query(sql`
      delete from platform.costly_request_count
      where limit_id = ${requestClass}::text
        and key_kind = ${key.kind}::text
        and key_value = ${key.value}::text
        and window_start < to_timestamp(${row.window_epoch}::bigint)
    `);
    // Anyone's, by age: found through the index on `window_start`.
    await tx.query(sql`
      delete from platform.costly_request_count
      where (limit_id, key_kind, key_value, window_start) in (
        select ended.limit_id, ended.key_kind, ended.key_value, ended.window_start
        from platform.costly_request_count as ended
        where ended.window_start < to_timestamp(
          ${nowSeconds}::bigint - greatest(
            ${this.longestConfiguredWindow}::bigint,
            coalesce((select max(window_seconds) from platform.rate_limit), 0)
          )
        )
        order by ended.window_start
        limit ${SWEPT_ROWS}::integer
        for update of ended skip locked
      )
    `);
  }

  private refusal(requestClass: CostlyRequestClass, keyKind: 'person' | 'network', row: CountRow) {
    return this.refusals.refuse(
      requestClass,
      keyKind,
      { maxRequests: row.max_requests, windowSeconds: row.window_seconds },
      row.retry_after_seconds,
    );
  }
}

function only(rows: readonly CountRow[]): CountRow {
  const [row] = rows;
  if (row === undefined) throw new Error('The count of costly requests returned no row.');
  return row;
}

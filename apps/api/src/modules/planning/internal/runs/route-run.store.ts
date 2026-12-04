import { Injectable } from '@nestjs/common';
import type {
  RouteRequest,
  RouteResponse,
  RouteRunEntry,
  RouteRunSummary,
} from '@promenade/contracts';

import { Database, sql, type Transaction } from '../../../../platform/database/index.ts';
import type { StoredRouteRun } from './run-measures.ts';

/** A request of a run as it is written: its answer is a stored Route request, named by its identifier. */
export interface RunEntryToStore {
  readonly position: number;
  readonly label: string;
  readonly request: RouteRequest;
  /** The answer and the Route request it was stored as, or `null` with the code it was refused with. */
  readonly answer: { readonly response: RouteResponse } | { readonly errorCode: string };
}

export interface RunToStore {
  readonly runId: string;
  readonly name: string;
  readonly cityId: string;
  /** In whole seconds since the Unix epoch. */
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly entries: readonly RunEntryToStore[];
}

/** The most runs a list gives: there are a few a day at most, and a page reads the latest. */
export const LISTED_RUNS = 200;

interface SummaryRow {
  run_id: string;
  name: string;
  city_id: string;
  started_at: string;
  finished_at: string;
  request_count: string;
}

interface EntryRow {
  position: number;
  label: string;
  request: RouteRequest;
  response: RouteResponse | null;
  error_code: string | null;
  prepare_millis: number | null;
  plan_millis: number | null;
  total_millis: number | null;
}

function summaryOf(row: SummaryRow): RouteRunSummary {
  // A `bigint` arrives as text; an instant and a count are far below what a number holds exactly.
  return {
    runId: row.run_id,
    name: row.name,
    cityId: row.city_id,
    startedAt: Number(row.started_at),
    finishedAt: Number(row.finished_at),
    requestCount: Number(row.request_count),
  };
}

function entryOf(row: EntryRow): RouteRunEntry {
  return {
    position: row.position,
    label: row.label,
    request: row.request,
    response: row.response,
    errorCode: row.error_code,
    timings:
      row.prepare_millis === null || row.plan_millis === null || row.total_millis === null
        ? null
        : {
            prepareMillis: row.prepare_millis,
            planMillis: row.plan_millis,
            totalMillis: row.total_millis,
          },
  };
}

/**
 * The named runs of Route requests: the tables `planning.route_run` and
 * `planning.route_run_entry`. An answered request of a run is also a row of
 * `planning.route_request`, written when it was answered; its timings are
 * read from there.
 */
@Injectable()
export class RouteRunStore {
  constructor(private readonly database: Database) {}

  /** Writes a run and its requests, in one unit of work. */
  async insert(tx: Transaction, run: RunToStore): Promise<void> {
    await tx.query(sql`
      insert into planning.route_run (run_id, name, city_id, started_at, finished_at)
      values (${run.runId}, ${run.name}, ${run.cityId},
              to_timestamp(${run.startedAt}), to_timestamp(${run.finishedAt}))`);
    if (run.entries.length === 0) return;

    const entries = JSON.stringify(
      run.entries.map((entry) => ({
        position: entry.position,
        label: entry.label,
        request: entry.request,
        request_id: 'response' in entry.answer ? entry.answer.response.requestId : null,
        response: 'response' in entry.answer ? entry.answer.response : null,
        error_code: 'errorCode' in entry.answer ? entry.answer.errorCode : null,
      })),
    );
    await tx.query(sql`
      insert into planning.route_run_entry
        (run_id, position, label, request, request_id, response, error_code)
      select ${run.runId}::uuid, given.position, given.label, given.request, given.request_id,
             given.response, given.error_code
        from jsonb_to_recordset(${entries}::jsonb)
          as given(position integer, label text, request jsonb, request_id uuid,
                   response jsonb, error_code text)`);
  }

  /**
   * The runs, the latest first; at most {@link LISTED_RUNS}. Two runs started
   * in the same second are told apart by their identifiers, which begin with
   * the millisecond they were made (`run-id.ts`).
   */
  async list(): Promise<readonly RouteRunSummary[]> {
    const runs = await this.database.query<SummaryRow>(sql`
      select run.run_id, run.name, run.city_id,
             extract(epoch from run.started_at)::bigint as started_at,
             extract(epoch from run.finished_at)::bigint as finished_at,
             (select count(*) from planning.route_run_entry as entry
               where entry.run_id = run.run_id) as request_count
        from planning.route_run as run
       order by run.started_at desc, run.run_id desc
       limit ${LISTED_RUNS}`);
    return runs.rows.map(summaryOf);
  }

  /** A run as it was written; its measures are counted by whoever reads it (`run-measures.ts`). */
  async read(runId: string): Promise<StoredRouteRun | null> {
    const runs = await this.database.query<SummaryRow>(sql`
      select run.run_id, run.name, run.city_id,
             extract(epoch from run.started_at)::bigint as started_at,
             extract(epoch from run.finished_at)::bigint as finished_at,
             (select count(*) from planning.route_run_entry as entry
               where entry.run_id = run.run_id) as request_count
        from planning.route_run as run
       where run.run_id = ${runId}`);
    const [row] = runs.rows;
    if (row === undefined) return null;

    const entries = await this.database.query<EntryRow>(sql`
      select entry.position, entry.label, entry.request, entry.response, entry.error_code,
             asked.prepare_millis, asked.plan_millis, asked.total_millis
        from planning.route_run_entry as entry
        left join planning.route_request as asked on asked.request_id = entry.request_id
       where entry.run_id = ${runId}
       order by entry.position`);

    return { ...summaryOf(row), entries: entries.rows.map(entryOf) };
  }
}

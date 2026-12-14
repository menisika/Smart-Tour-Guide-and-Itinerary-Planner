import { Database, type Queryable, sql } from '../../../../platform/database/index.ts';

/**
 * What the Sources tab of the console reads of the tables of the base
 * (S1.3-08; ADR-0030, points 10 and 11; ADR-0031, points 15 and 21): the
 * ledger of runs, the runs of popularity, the readings of the websites, the
 * held runs, the change records the runs wrote and the Places counted. Every
 * statement reads; nothing here writes.
 */

/** A line of the ledger as the tab reads it. */
export interface LedgerLine {
  readonly runId: string;
  readonly sourceId: string;
  readonly areaId: string;
  readonly licence: string;
  readonly state: 'succeeded' | 'failed';
  readonly finishedAt: Date;
  readonly fetched: number | null;
  readonly matched: number | null;
  readonly unmatched: number | null;
  readonly unanswered: number;
}

/** A run of a check as its ledger shows it. */
export interface RunCounts {
  readonly runId: string;
  readonly at: Date;
  readonly read: number | null;
  readonly proposed: number;
  readonly applied: number;
  readonly outcome: 'succeeded' | 'held' | 'failed';
}

/** One Source of popularity in a composition of a city. */
export interface PopularityRunSource {
  readonly sourceId: string;
  readonly state: 'fresh' | 'kept' | 'off';
  readonly found: number;
}

/** The last composition of popularity of a city. */
export interface PopularityRun {
  readonly runId: string;
  readonly finishedAt: Date;
  readonly sources: readonly PopularityRunSource[];
}

/** The last reading of the websites of a city's Places, by its run. */
export interface WebsiteRun {
  readonly runKey: string;
  readonly at: Date;
  readonly readings: number;
  /** Websites read whole: their page answered and named the Place or its street, or not. */
  readonly read: number;
  /** Websites that did not answer, or no longer exist. */
  readonly unanswered: number;
}

/** The kinds of change record that change something: what "found" and "proposed" count. */
const CHANGES = ['attribute', 'closed', 'reopened'];

interface LineRow {
  run_id: string;
  source_id: string;
  area_id: string;
  licence: string;
  state: 'succeeded' | 'failed';
  finished_at: Date;
  records_fetched: number | null;
  records_matched: number | null;
  records_unmatched: number | null;
  unanswered: number;
}

function lineOf(row: LineRow): LedgerLine {
  return {
    runId: row.run_id,
    sourceId: row.source_id,
    areaId: row.area_id,
    licence: row.licence,
    state: row.state,
    finishedAt: row.finished_at,
    fetched: row.records_fetched,
    matched: row.records_matched,
    unmatched: row.records_unmatched,
    unanswered: row.unanswered,
  };
}

export class SourcesTabReads {
  constructor(private readonly database: Pick<Database, 'query'>) {}

  /**
   * The last line of each of these Sources over one of these areas, and the
   * last one that succeeded — whose snapshot is in force and whose matching
   * the share is read from.
   */
  async lastLines(
    sourceIds: readonly string[],
    areaIds: readonly string[],
  ): Promise<{
    readonly last: ReadonlyMap<string, LedgerLine>;
    readonly lastSucceeded: ReadonlyMap<string, LedgerLine>;
  }> {
    if (sourceIds.length === 0) return { last: new Map(), lastSucceeded: new Map() };
    const found = await this.database.query<LineRow & { last_succeeded: boolean }>(sql`
      select * from (
        select distinct on (source_id)
               run_id::text as run_id, source_id, area_id, licence, state, finished_at,
               records_fetched, records_matched, records_unmatched,
               (requests_failed + requests_throttled)::integer as unanswered,
               false as last_succeeded
          from places.source_run
         where source_id = any(${[...sourceIds]}::text[]) and area_id = any(${[...areaIds]}::text[])
         order by source_id, finished_at desc, run_id desc
      ) last
      union all
      select * from (
        select distinct on (source_id)
               run_id::text as run_id, source_id, area_id, licence, state, finished_at,
               records_fetched, records_matched, records_unmatched,
               (requests_failed + requests_throttled)::integer as unanswered,
               true as last_succeeded
          from places.source_run
         where source_id = any(${[...sourceIds]}::text[]) and area_id = any(${[...areaIds]}::text[])
           and state = 'succeeded'
         order by source_id, finished_at desc, run_id desc
      ) succeeded
    `);
    const last = new Map<string, LedgerLine>();
    const lastSucceeded = new Map<string, LedgerLine>();
    for (const row of found.rows) {
      (row.last_succeeded ? lastSucceeded : last).set(row.source_id, lineOf(row));
    }
    return { last, lastSucceeded };
  }

  /** The last composition of popularity of a city that finished; `null` when none did. */
  async lastPopularityRun(cityId: string): Promise<PopularityRun | null> {
    const found = await this.database.query<{
      run_id: string;
      finished_at: Date;
      sources: { sourceId: string; state: PopularityRunSource['state']; found: number }[];
    }>(sql`
      select run_id::text as run_id, finished_at, sources
        from places.popularity_run
       where city_id = ${cityId} and finished_at is not null
       order by finished_at desc, run_id desc
       limit 1
    `);
    const [row] = found.rows;
    if (row === undefined) return null;
    return {
      runId: row.run_id,
      finishedAt: row.finished_at,
      sources: row.sources.map(({ sourceId, state, found: count }) => ({
        sourceId,
        state,
        found: count,
      })),
    };
  }

  /** The last run of the website check over the Places of a city — or of every city — that read any. */
  async lastWebsiteRun(cityId: string | null): Promise<WebsiteRun | null> {
    const found = await this.database.query<{
      run_key: string;
      at: Date;
      readings: number;
      read: number;
      unanswered: number;
    }>(sql`
      select reading.run_key, max(reading.checked_at) as at, count(*)::integer as readings,
             count(*) filter (where reading.outcome in ('read', 'not-evidence'))::integer as read,
             count(*) filter (where reading.outcome in ('failed', 'gone'))::integer as unanswered
        from places.website_reading reading
        join places.place place on place.place_id = reading.place_id
       where ${cityId}::text is null or place.city_id = ${cityId}::text
       group by reading.run_key
       order by max(reading.checked_at) desc, reading.run_key desc
       limit 1
    `);
    const [row] = found.rows;
    return row === undefined
      ? null
      : {
          runKey: row.run_key,
          at: row.at,
          readings: row.readings,
          read: row.read,
          unanswered: row.unanswered,
        };
  }

  /**
   * How many Places, not merged into another, lie in a city — or in these
   * regions — and how many of them no Curator decided anything of (ADR-0030,
   * point 11): no record of a Curator's, and none a Curator decided.
   */
  async coverage(
    where: { readonly cityId: string } | { readonly regionIds: readonly string[] },
  ): Promise<{ readonly places: number; readonly unreviewed: number }> {
    const cityId = 'cityId' in where ? where.cityId : null;
    const regionIds = 'regionIds' in where ? [...where.regionIds] : null;
    const found = await this.database.query<{ places: number; unreviewed: number }>(sql`
      select count(*)::integer as places,
             count(*) filter (
               where not exists (
                 select 1 from places.change_record decided
                  where decided.place_id = place.place_id
                    and (decided.origin_key = 'curator' or decided.decided_by is not null)
               )
             )::integer as unreviewed
        from places.place place
       where place.merged_into_place_id is null
         and (${cityId}::text is null or place.city_id = ${cityId}::text)
         and (${regionIds}::text[] is null or place.region_id = any(${regionIds}::text[]))
    `);
    const [row] = found.rows;
    return { places: row?.places ?? 0, unreviewed: row?.unreviewed ?? 0 };
  }

  /** The areas of a city. */
  async areasOfCity(cityId: string): Promise<readonly string[]> {
    const found = await this.database.query<{ area_id: string }>(sql`
      select area_id from places.area where city_id = ${cityId} order by area_id
    `);
    return found.rows.map((row) => row.area_id);
  }

  /** How many doubtful pairs of these areas a Curator decided. */
  async decidedPairs(areaIds: readonly string[]): Promise<number> {
    const found = await this.database.query<{ decided: number }>(sql`
      select count(*)::integer as decided
        from places.doubtful_match
       where area_id = any(${[...areaIds]}::text[]) and state <> 'open'
    `);
    return found.rows[0]?.decided ?? 0;
  }

  /** When each doubtful pair was queued, by `<Source> <record> <Place>`. */
  async pairsQueuedAt(areaIds: readonly string[]): Promise<ReadonlyMap<string, Date>> {
    const found = await this.database.query<{
      source_id: string;
      record_id: string;
      place_id: string;
      created_at: Date;
    }>(sql`
      select source_id, record_id, place_id::text as place_id, created_at
        from places.doubtful_match
       where area_id = any(${[...areaIds]}::text[]) and state = 'open'
    `);
    return new Map(
      found.rows.map((row) => [
        `${row.source_id} ${row.record_id} ${row.place_id}`,
        row.created_at,
      ]),
    );
  }

  /** The record of a Source each of these Places is linked to, by Place. */
  async linkedRecords(
    sourceId: string,
    placeIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    if (placeIds.length === 0) return new Map();
    const found = await this.database.query<{ place_id: string; record_id: string }>(sql`
      select distinct on (place_id) place_id::text as place_id, record_id
        from places.source_link
       where source_id = ${sourceId} and place_id = any(${[...placeIds]}::bigint[])
       order by place_id, record_id
    `);
    return new Map(found.rows.map((row) => [row.place_id, row.record_id]));
  }

  /**
   * Change records — of an attribute, a closure, a reopening — written by the
   * runs of these Sources that ended in the last thirty days.
   */
  async changesOfSources(sourceIds: readonly string[], since: Date): Promise<number> {
    if (sourceIds.length === 0) return 0;
    const found = await this.database.query<{ changes: number }>(sql`
      select count(*)::integer as changes
        from places.change_record record
        join places.source_run line on line.run_id = record.run_id
       where line.source_id = any(${[...sourceIds]}::text[])
         and line.finished_at >= ${since}
         and record.subject_kind = any(${CHANGES}::text[])
    `);
    return found.rows[0]?.changes ?? 0;
  }

  /** Changes the rule of Key Places wrote since then: what the check of popularity changed. */
  async keyPlaceChanges(since: Date): Promise<number> {
    const found = await this.database.query<{ changes: number }>(sql`
      select count(*)::integer as changes
        from places.change_record
       where origin_key = 'derived:key-places' and created_at >= ${since}
         and subject_kind = any(${CHANGES}::text[])
    `);
    return found.rows[0]?.changes ?? 0;
  }

  /**
   * The runs of these Sources, newest first: what each read, and the change
   * records it wrote — applied without a person, and proposed to a Curator
   * (counting once a proposal a Curator accepted as a new record) — and
   * whether it was held (ADR-0031, point 12). A held run that was released
   * stands as succeeded.
   */
  async runsOfSources(sourceIds: readonly string[], limit: number): Promise<readonly RunCounts[]> {
    if (sourceIds.length === 0) return [];
    const found = await this.database.query<{
      run_id: string;
      finished_at: Date;
      state: 'succeeded' | 'failed';
      records_fetched: number | null;
      applied: number;
      proposed: number;
      held: boolean;
    }>(sql`
      select line.run_id::text as run_id, line.finished_at, line.state, line.records_fetched,
             (select count(*) from places.change_record record
               where record.run_id = line.run_id and record.state = 'applied'
                 and record.subject_kind in ('attribute', 'closed', 'reopened', 'created')
             )::integer as applied,
             (select count(*) from places.change_record record
               where record.run_id = line.run_id
                 and record.subject_kind = any(${CHANGES}::text[])
                 and (record.state in ('proposed', 'rejected', 'superseded')
                      or (record.state = 'accepted'
                          and not exists (select 1 from places.change_record stale
                                           where stale.superseded_by = record.change_record_id)))
             )::integer as proposed,
             exists (select 1 from places.held_run held
                      where line.run_id = any(held.source_run_ids) and held.state <> 'released'
             ) as held
        from places.source_run line
       where line.source_id = any(${[...sourceIds]}::text[])
       order by line.finished_at desc, line.run_id desc
       limit ${limit}
    `);
    return found.rows.map((row) => ({
      runId: row.run_id,
      at: row.finished_at,
      read: row.records_fetched,
      proposed: row.proposed,
      applied: row.applied,
      outcome: row.state === 'failed' ? 'failed' : row.held ? 'held' : 'succeeded',
    }));
  }

  /** The compositions of popularity, newest first, with what their Sources found. */
  async popularityRuns(limit: number): Promise<readonly RunCounts[]> {
    const found = await this.database.query<{
      run_id: string;
      finished_at: Date;
      read: number;
      kept: boolean;
    }>(sql`
      select run.run_id::text as run_id, run.finished_at,
             coalesce((select sum((source ->> 'found')::integer)
                         from jsonb_array_elements(run.sources) as source
                        where source ->> 'state' = 'fresh'), 0)::integer as read,
             exists (select 1 from jsonb_array_elements(run.sources) as source
                      where source ->> 'state' = 'kept') as kept
        from places.popularity_run run
       where run.finished_at is not null
       order by run.finished_at desc, run.run_id desc
       limit ${limit}
    `);
    return found.rows.map((row) => ({
      runId: row.run_id,
      at: row.finished_at,
      read: row.read,
      proposed: 0,
      applied: 0,
      outcome: row.kept ? 'failed' : 'succeeded',
    }));
  }

  /**
   * The runs of the website check, newest first: the websites each read, and
   * the readings it left for a Curator — a fragment or hours from markup.
   */
  async websiteRuns(limit: number): Promise<readonly RunCounts[]> {
    const found = await this.database.query<{
      run_key: string;
      at: Date;
      read: number;
      proposed: number;
    }>(sql`
      select run_key, max(checked_at) as at, count(*)::integer as read,
             count(*) filter (where fragment is not null or markup_hours is not null)::integer
               as proposed
        from places.website_reading
       group by run_key
       order by max(checked_at) desc, run_key desc
       limit ${limit}
    `);
    return found.rows.map((row) => ({
      runId: row.run_key,
      at: row.at,
      read: row.read,
      proposed: row.proposed,
      applied: 0,
      outcome: 'succeeded',
    }));
  }

  /** Whether a Place is in the base: a text we never issued names nothing. */
  async placeExists(placeId: string, on: Queryable = this.database): Promise<boolean> {
    if (!/^[1-9][0-9]{0,17}$/.test(placeId)) return false;
    const found = await on.query<{ found: boolean }>(sql`
      select exists (select 1 from places.place where place_id = ${placeId}::bigint) as found
    `);
    return found.rows[0]?.found ?? false;
  }
}

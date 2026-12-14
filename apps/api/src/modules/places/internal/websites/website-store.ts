import type { KeyPlaceHow, PlaceName } from '@promenade/contracts';

import { type Database, type Queryable, sql } from '../../../../platform/database/index.ts';
import { VIEWS_SOURCE } from '../curator/console-reads.ts';

/** How a reading of a website went (`places.website_reading`). */
export type ReadingOutcome = 'read' | 'not-evidence' | 'refused' | 'gone' | 'failed';
/** What is left of it for a Curator. */
export type ReadingState = 'open' | 'entered' | 'dismissed' | 'settled';

/** A reading to write: one Place, one run. */
export interface NewReading {
  readonly runKey: string;
  readonly placeId: string;
  readonly address: string;
  readonly checkedAt: Date;
  readonly outcome: ReadingOutcome;
  readonly why: string | null;
  readonly status: number | null;
  readonly sha256: string | null;
  readonly fragment: string | null;
  readonly markupHours: string | null;
  readonly namesPlace: boolean | null;
  readonly state: ReadingState;
  readonly recordId: string | null;
}

export interface Reading extends NewReading {
  readonly readingId: string;
  readonly decidedAt: Date | null;
  readonly decidedBy: string | null;
}

interface ReadingRow {
  reading_id: string;
  run_key: string;
  place_id: string;
  address: string;
  checked_at: Date;
  outcome: ReadingOutcome;
  why: string | null;
  status: number | null;
  sha256: string | null;
  fragment: string | null;
  markup_hours: string | null;
  names_place: boolean | null;
  state: ReadingState;
  record_id: string | null;
  decided_at: Date | null;
  decided_by: string | null;
}

function readingOf(row: ReadingRow): Reading {
  return {
    readingId: row.reading_id,
    runKey: row.run_key,
    placeId: row.place_id,
    address: row.address,
    checkedAt: row.checked_at,
    outcome: row.outcome,
    why: row.why,
    status: row.status,
    sha256: row.sha256,
    fragment: row.fragment,
    markupHours: row.markup_hours,
    namesPlace: row.names_place,
    state: row.state,
    recordId: row.record_id,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
  };
}

/** A Place the website check or the list to check in person may take: one of an area opened to a Curator. */
export interface WatchedPlace {
  readonly placeId: string;
  readonly cityId: string | null;
  readonly kindId: string;
  readonly names: readonly PlaceName[];
  readonly tags: Readonly<Record<string, string>>;
  readonly keyPlace: KeyPlaceHow | null;
  readonly views: number | null;
  /** When its status was last confirmed by a confirmation record; `null` when never since it was gathered. */
  readonly lastConfirmedAt: Date | null;
  readonly hidden: boolean;
}

/**
 * The tables of the website Freshness Check and of the list of Places to
 * check in person (ADR-0031, points 17 and 19): `places.website_reading`, and
 * what both read of the Places of the areas opened to a Curator. Every
 * instant is the caller's.
 */
export class WebsiteStore {
  constructor(private readonly database: Pick<Database, 'query'>) {}

  /**
   * The Places of the areas opened to a Curator — of one city, or of every
   * one — that are not closed for good, merged or removed, with what the
   * check and the list read of them.
   */
  async watchedPlaces(
    cityId: string | null,
    on: Queryable = this.database,
  ): Promise<WatchedPlace[]> {
    const found = await on.query<{
      place_id: string;
      city_id: string | null;
      kind_id: string;
      names: PlaceName[];
      tags: Record<string, string>;
      key_place: KeyPlaceHow | null;
      views: number | null;
      confirmed_at: Date | null;
      hidden: boolean;
    }>(sql`
      select place.place_id::text as place_id, place.city_id, place.kind_id, place.tags,
             place.key_place, place.hidden,
             (select coalesce(jsonb_agg(jsonb_build_object(
                       'locale', named.locale, 'name', named.name,
                       'origin', named.origin, 'local', named.is_local)
                       order by named.is_local desc, named.locale), '[]'::jsonb)
                from places.place_name named
               where named.place_id = place.place_id) as names,
             (select round(observed.value)::integer
                from places.popularity_observation observed
               where observed.place_id = place.place_id
                 and observed.source_id = ${VIEWS_SOURCE}
                 and observed.found
               order by observed.period desc
               limit 1) as views,
             (select confirmation.created_at
                from places.change_record confirmation
               where confirmation.change_record_id = place.status_confirmed_by
                 and confirmation.subject_kind = 'confirmed') as confirmed_at
        from places.place place
       where place.merged_into_place_id is null
         and place.removed_at is null
         and place.status <> 'permanently-closed'
         and (${cityId}::text is null or place.city_id = ${cityId})
         and exists (select from places.area area
                      where area.opened_to_curator
                        and ST_Covers(area.boundary, place.location))
       order by place.place_id
    `);
    return found.rows.map((row) => ({
      placeId: row.place_id,
      cityId: row.city_id,
      kindId: row.kind_id,
      names: row.names,
      tags: row.tags,
      keyPlace: row.key_place,
      views: row.views,
      lastConfirmedAt: row.confirmed_at,
      hidden: row.hidden,
    }));
  }

  /** Every Place of the base that writes a website, with its tags: whose addresses could be shared. */
  async placesWithWebsites(
    on: Queryable = this.database,
  ): Promise<{ readonly placeId: string; readonly tags: Record<string, string> }[]> {
    const found = await on.query<{ place_id: string; tags: Record<string, string> }>(sql`
      select place_id::text as place_id, tags
        from places.place
       where merged_into_place_id is null
         and removed_at is null
         and (tags ? 'website' or tags ? 'contact:website' or tags ? 'url')
       order by place_id
    `);
    return found.rows.map((row) => ({ placeId: row.place_id, tags: row.tags }));
  }

  /**
   * Of these Places, those read since `since` with an outcome that is no
   * failure: a website is read once a quarter, a refusal is accepted until
   * the next one, and only a failed reading is tried again.
   */
  async readSince(placeIds: readonly string[], since: Date): Promise<ReadonlySet<string>> {
    if (placeIds.length === 0) return new Set();
    const found = await this.database.query<{ place_id: string }>(sql`
      select distinct place_id::text as place_id
        from places.website_reading
       where place_id = any(${[...placeIds]}::bigint[])
         and checked_at >= ${since}
         and outcome <> 'failed'
    `);
    return new Set(found.rows.map((row) => row.place_id));
  }

  /** The last reading of each of these Places. */
  async lastReadings(
    placeIds: readonly string[],
    on: Queryable = this.database,
  ): Promise<ReadonlyMap<string, Reading>> {
    if (placeIds.length === 0) return new Map();
    const found = await on.query<ReadingRow>(sql`
      select distinct on (place_id)
             reading_id::text as reading_id, run_key, place_id::text as place_id, address,
             checked_at, outcome, why, status, sha256, fragment, markup_hours, names_place,
             state, record_id::text as record_id, decided_at, decided_by
        from places.website_reading
       where place_id = any(${[...placeIds]}::bigint[])
       order by place_id, checked_at desc, reading_id desc
    `);
    return new Map(found.rows.map((row) => [row.place_id, readingOf(row)]));
  }

  /** The readings a Curator has to answer, of these Places, the newest first. */
  async openReadings(placeIds: readonly string[]): Promise<Reading[]> {
    if (placeIds.length === 0) return [];
    const found = await this.database.query<ReadingRow>(sql`
      select reading_id::text as reading_id, run_key, place_id::text as place_id, address,
             checked_at, outcome, why, status, sha256, fragment, markup_hours, names_place,
             state, record_id::text as record_id, decided_at, decided_by
        from places.website_reading
       where place_id = any(${[...placeIds]}::bigint[])
         and state = 'open'
       order by checked_at desc, reading_id desc
    `);
    return found.rows.map(readingOf);
  }

  /** The reading of a Place in a run, once it was written. */
  async readingOfRun(runKey: string, placeId: string, on: Queryable): Promise<Reading | null> {
    const found = await on.query<ReadingRow>(sql`
      select reading_id::text as reading_id, run_key, place_id::text as place_id, address,
             checked_at, outcome, why, status, sha256, fragment, markup_hours, names_place,
             state, record_id::text as record_id, decided_at, decided_by
        from places.website_reading
       where run_key = ${runKey} and place_id = ${placeId}::bigint
    `);
    const [row] = found.rows;
    return row === undefined ? null : readingOf(row);
  }

  /** A reading, held for the caller's unit of work until it ends. */
  async readingForUpdate(readingId: string, on: Queryable): Promise<Reading | null> {
    if (!/^\d{1,18}$/.test(readingId)) return null;
    const found = await on.query<ReadingRow>(sql`
      select reading_id::text as reading_id, run_key, place_id::text as place_id, address,
             checked_at, outcome, why, status, sha256, fragment, markup_hours, names_place,
             state, record_id::text as record_id, decided_at, decided_by
        from places.website_reading
       where reading_id = ${readingId}::bigint
         for update
    `);
    const [row] = found.rows;
    return row === undefined ? null : readingOf(row);
  }

  /** Writes a reading; a second write of a Place in a run writes nothing and answers the first. */
  async write(reading: NewReading, on: Queryable): Promise<Reading> {
    await on.query(sql`
      insert into places.website_reading
        (run_key, place_id, address, checked_at, outcome, why, status, sha256, fragment,
         markup_hours, names_place, state, record_id)
      values (${reading.runKey}, ${reading.placeId}::bigint, ${reading.address},
              ${reading.checkedAt}, ${reading.outcome}, ${reading.why}, ${reading.status},
              ${reading.sha256}, ${reading.fragment}, ${reading.markupHours},
              ${reading.namesPlace}, ${reading.state}, ${reading.recordId}::bigint)
      on conflict (run_key, place_id) do nothing
    `);
    const written = await this.readingOfRun(reading.runKey, reading.placeId, on);
    if (written === null) throw new Error('The reading of the website was not written.');
    return written;
  }

  /** A Curator answered a reading. */
  async decide(
    readingId: string,
    decision: {
      readonly state: 'entered' | 'dismissed';
      readonly recordId: string | null;
      readonly curatorId: string | null;
    },
    on: Queryable,
  ): Promise<void> {
    await on.query(sql`
      update places.website_reading
         set state = ${decision.state},
             record_id = coalesce(${decision.recordId}::bigint, record_id),
             decided_by = ${decision.curatorId},
             decided_at = now()
       where reading_id = ${readingId}::bigint
         and state = 'open'
    `);
  }
}

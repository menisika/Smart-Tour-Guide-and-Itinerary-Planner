import type { ChangeEvidence, ChangeOrigin, GeoPoint } from '@promenade/contracts';

import {
  Database,
  type Queryable,
  sql,
  type Transaction,
} from '../../../../platform/database/index.ts';
import { originKeyOf, type PlaceState } from '../changes/attributes.ts';
import type { LinkedBy, PairEvidence } from '../matching/matcher.ts';

/** A link of a record to a Place, as it is kept. */
export interface KeptLink {
  readonly placeId: string;
  readonly linkedBy: LinkedBy | 'adopted' | 'curator';
  /** Since when the runs of its Source no longer give the record; `null` while they do. */
  readonly goneSince: Date | null;
}

/** Two origins that disagree on an attribute where no Curator looks (ADR-0031, point 11). */
export interface Disagreement {
  readonly placeId: string;
  readonly attribute: string;
  readonly originKey: string;
  readonly offered: unknown;
  readonly runId: string | null;
}

/** A link to write. */
export interface NewLink {
  readonly sourceId: string;
  readonly recordId: string;
  readonly placeId: string;
  readonly linkedBy: LinkedBy | 'adopted';
  readonly score: number | null;
  readonly runId: string;
}

/** The first record of a Place: made from a record, or adopting a Place loaded from a seed. */
export interface FirstRecord {
  readonly placeId: string;
  readonly initial: PlaceState;
  readonly adopted: boolean;
  readonly origin: ChangeOrigin;
  readonly evidence: ChangeEvidence;
  readonly runId: string;
  /** The attributes the record sets: every one for a Place made, those the Source agrees with for one adopted. */
  readonly sets: readonly string[];
}

/** A doubtful pair in an area opened to a Curator, for the queue. */
export interface QueuedPair {
  readonly sourceId: string;
  readonly recordId: string;
  readonly placeId: string;
  readonly areaId: string;
  readonly score: number;
  readonly evidence: PairEvidence;
  readonly runId: string;
}

/** A pair of the queue, as the Sources tab shows it (S1.3-08). */
export interface DoubtfulMatch {
  readonly sourceId: string;
  readonly recordId: string;
  readonly placeId: string;
  readonly areaId: string;
  readonly score: number;
  readonly evidence: PairEvidence;
  readonly state: 'open' | 'accepted' | 'rejected';
}

/**
 * The tables a gathering writes besides the Places and their records
 * (S1.3-04): the links of records to Places (`places.source_link`), the queue
 * of doubtful matches (`places.doubtful_match`), and what the rules read of
 * the base — the Places a Curator decided on, the areas opened to one.
 */
export class SqlGatheringStore {
  constructor(private readonly database: Database) {}

  /** The links kept for the records of these Sources, by `<Source> <record>`. */
  async links(sourceIds: readonly string[]): Promise<ReadonlyMap<string, KeptLink>> {
    const found = await this.database.query<{
      source_id: string;
      record_id: string;
      place_id: string;
      linked_by: KeptLink['linkedBy'];
      gone_since: Date | null;
    }>(sql`
      select source_id, record_id, place_id::text as place_id, linked_by, gone_since
        from places.source_link
       where source_id = any(${[...sourceIds]}::text[])
    `);
    return new Map(
      found.rows.map((row) => [
        `${row.source_id} ${row.record_id}`,
        { placeId: row.place_id, linkedBy: row.linked_by, goneSince: row.gone_since },
      ]),
    );
  }

  /** The pairs a Curator rejected, as `<Source> <record> <Place>`. */
  async rejected(sourceIds: readonly string[]): Promise<ReadonlySet<string>> {
    const found = await this.database.query<{ pair: string }>(sql`
      select source_id || ' ' || record_id || ' ' || place_id::text as pair
        from places.doubtful_match
       where state = 'rejected' and source_id = any(${[...sourceIds]}::text[])
    `);
    return new Set(found.rows.map((row) => row.pair));
  }

  /** Of these Places, those a Curator decided something of: protected (ADR-0030, point 2). */
  async decidedByCurator(
    placeIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<ReadonlySet<string>> {
    const found = await queryable.query<{ place_id: string }>(sql`
      select distinct place_id::text as place_id
        from places.change_record
       where place_id = any(${[...placeIds]}::bigint[])
         and (origin_key = 'curator' or decided_by is not null)
    `);
    return new Set(found.rows.map((row) => row.place_id));
  }

  /** Of these Places, the area opened to a Curator each lies in, the smallest first. */
  async openedAreas(
    placeIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<ReadonlyMap<string, string>> {
    const found = await queryable.query<{ place_id: string; area_id: string }>(sql`
      select distinct on (place.place_id) place.place_id::text as place_id, area.area_id
        from places.place place
        join places.area area
          on area.opened_to_curator and ST_Covers(area.boundary, place.location)
       where place.place_id = any(${[...placeIds]}::bigint[])
       order by place.place_id, ST_Area(area.boundary), area.area_id
    `);
    return new Map(found.rows.map((row) => [row.place_id, row.area_id]));
  }

  /** Of these Places, the area each lies in, the smallest one; a Place in none is left out. */
  async areasOf(
    placeIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<ReadonlyMap<string, string>> {
    const found = await queryable.query<{ place_id: string; area_id: string }>(sql`
      select distinct on (place.place_id) place.place_id::text as place_id, area.area_id
        from places.place place
        join places.area area on ST_Covers(area.boundary, place.location)
       where place.place_id = any(${[...placeIds]}::bigint[])
       order by place.place_id, ST_Area(area.boundary), area.area_id
    `);
    return new Map(found.rows.map((row) => [row.place_id, row.area_id]));
  }

  /** Of these Places, those that have a first record: made by a gathering, or adopted by one. */
  async recorded(
    placeIds: readonly string[],
    queryable: Queryable = this.database,
  ): Promise<ReadonlySet<string>> {
    const found = await queryable.query<{ place_id: string }>(sql`
      select distinct place_id::text as place_id
        from places.change_record
       where place_id = any(${[...placeIds]}::bigint[]) and subject_kind = 'created'
    `);
    return new Set(found.rows.map((row) => row.place_id));
  }

  /**
   * The city and region each point lies in: the smallest city of these
   * regions whose boundary covers it, with its region; outside every city,
   * the region of the smallest area that covers it; and else the region given.
   */
  async whereEach(
    points: readonly GeoPoint[],
    regionIds: readonly string[],
    otherwise: string,
  ): Promise<readonly { readonly regionId: string; readonly cityId: string | null }[]> {
    if (points.length === 0) return [];
    const found = await this.database.query<{
      position: number;
      city_region_id: string | null;
      city_id: string | null;
      area_region_id: string | null;
    }>(sql`
      select given.position::integer as position, city.region_id as city_region_id, city.city_id,
             area.region_id as area_region_id
        from jsonb_array_elements(${JSON.stringify(points)}::jsonb) with ordinality as given(point, position)
        cross join lateral (
          select ST_SetSRID(ST_MakePoint((given.point ->> 'longitude')::float8,
                                         (given.point ->> 'latitude')::float8), 4326) as at
        ) as spot
        left join lateral (
          select held.city_id, held.region_id
            from places.city held
           where held.region_id = any(${[...regionIds]}::text[])
             and ST_Covers(held.boundary, spot.at)
           order by ST_Area(held.boundary), held.city_id
           limit 1
        ) city on true
        left join lateral (
          select held.region_id
            from places.area held
           where held.region_id = any(${[...regionIds]}::text[])
             and ST_Covers(held.boundary, spot.at)
           order by ST_Area(held.boundary), held.area_id
           limit 1
        ) area on true
       order by given.position
    `);
    return found.rows.map((row) => ({
      regionId: row.city_region_id ?? row.area_region_id ?? otherwise,
      cityId: row.city_id,
    }));
  }

  /**
   * Puts every Place of these regions in the city and region it lies in, as
   * {@link whereEach} finds them: a city loaded after its Places were
   * gathered takes them in. Which city a Place belongs to follows from its
   * position and the boundaries of the cities, which are data of the cities,
   * not of the Place; so it is written as it is, with no change record.
   * Answers how many Places moved.
   */
  async assignCities(
    tx: Transaction,
    regionIds: readonly string[],
    otherwise: string,
  ): Promise<number> {
    const moved = await tx.query(sql`
      with placed as (
        select place.place_id,
               coalesce(city.region_id, area.region_id, ${otherwise}::text) as region_id,
               city.city_id
          from places.place place
          left join lateral (
            select held.city_id, held.region_id
              from places.city held
             where held.region_id = any(${[...regionIds]}::text[])
               and ST_Covers(held.boundary, place.location)
             order by ST_Area(held.boundary), held.city_id
             limit 1
          ) city on true
          left join lateral (
            select held.region_id
              from places.area held
             where held.region_id = any(${[...regionIds]}::text[])
               and ST_Covers(held.boundary, place.location)
             order by ST_Area(held.boundary), held.area_id
             limit 1
          ) area on true
         where place.region_id = any(${[...regionIds]}::text[])
      )
      update places.place place
         set city_id = placed.city_id, region_id = placed.region_id
        from placed
       where place.place_id = placed.place_id
         and (place.city_id is distinct from placed.city_id
              or place.region_id is distinct from placed.region_id)
    `);
    return moved.rowCount;
  }

  /** Writes new links; a record linked already keeps its Place. */
  async writeLinks(tx: Transaction, links: readonly NewLink[]): Promise<void> {
    if (links.length === 0) return;
    await tx.query(sql`
      insert into places.source_link (source_id, record_id, place_id, linked_by, score, run_id)
      select given.source_id, given.record_id, given.place_id, given.linked_by, given.score,
             given.run_id
        from jsonb_to_recordset(${JSON.stringify(
          links.map((link) => ({
            source_id: link.sourceId,
            record_id: link.recordId,
            place_id: link.placeId,
            linked_by: link.linkedBy,
            score: link.score,
            run_id: link.runId,
          })),
        )}::jsonb) as given(source_id text, record_id text, place_id bigint, linked_by text,
                            score integer, run_id bigint)
      on conflict (source_id, record_id) do nothing
    `);
  }

  /**
   * Marks the linked records of a Source its run no longer gave as gone since
   * `now` — the clock of the run, which the status rules count the days of
   * an absence by — and those it gives again as back. A run that gives what
   * the last one gave writes nothing.
   */
  async markSeen(
    tx: Transaction,
    sourceId: string,
    recordIds: readonly string[],
    now: Date,
  ): Promise<void> {
    await tx.query(sql`
      update places.source_link link
         set gone_since = null
       where link.source_id = ${sourceId}
         and link.gone_since is not null
         and link.record_id = any(${[...recordIds]}::text[])
    `);
    await tx.query(sql`
      update places.source_link link
         set gone_since = ${now}
       where link.source_id = ${sourceId}
         and link.gone_since is null
         and not (link.record_id = any(${[...recordIds]}::text[]))
    `);
  }

  /**
   * Links a record to another Place: the Place made of a record that moved
   * beyond the set distance (ADR-0031, point 10), which leaves the old Place
   * behind to be closed.
   */
  async relink(
    tx: Transaction,
    link: {
      readonly sourceId: string;
      readonly recordId: string;
      readonly placeId: string;
      readonly runId: string;
    },
  ): Promise<void> {
    await tx.query(sql`
      update places.source_link
         set place_id = ${link.placeId}::bigint, linked_by = 'created', score = null,
             run_id = ${link.runId}::bigint, linked_at = now(), gone_since = null
       where source_id = ${link.sourceId} and record_id = ${link.recordId}
    `);
  }

  /**
   * Counts what two origins disagree on where no Curator looks, and lets go
   * of a disagreement that is over: `kept` are the disagreements of this run,
   * `settled` the Place, attribute and origin of every other value it offered.
   */
  async recordDisagreements(
    tx: Transaction,
    kept: readonly Disagreement[],
    settled: readonly Pick<Disagreement, 'placeId' | 'attribute' | 'originKey'>[],
    now: Date,
  ): Promise<void> {
    if (settled.length > 0) {
      await tx.query(sql`
        delete from places.disagreement held
         using jsonb_to_recordset(${JSON.stringify(
           settled.map((one) => ({
             place_id: one.placeId,
             attribute: one.attribute,
             origin_key: one.originKey,
           })),
         )}::jsonb) as given(place_id bigint, attribute text, origin_key text)
         where held.place_id = given.place_id
           and held.attribute = given.attribute
           and held.origin_key = given.origin_key
      `);
    }
    if (kept.length === 0) return;
    await tx.query(sql`
      insert into places.disagreement
        (place_id, attribute, origin_key, offered, first_seen_at, last_seen_at, run_id)
      select given.place_id, given.attribute, given.origin_key, given.offered, ${now}, ${now},
             given.run_id
        from jsonb_to_recordset(${JSON.stringify(
          kept.map((one) => ({
            place_id: one.placeId,
            attribute: one.attribute,
            origin_key: one.originKey,
            offered: one.offered,
            run_id: one.runId,
          })),
        )}::jsonb) as given(place_id bigint, attribute text, origin_key text, offered jsonb,
                            run_id bigint)
      on conflict (place_id, attribute, origin_key) do update
        set offered = excluded.offered, last_seen_at = excluded.last_seen_at,
            run_id = excluded.run_id
    `);
  }

  /** The disagreements counted, of these Places or of all, in the order of Place and attribute. */
  async disagreements(placeIds?: readonly string[]): Promise<readonly Disagreement[]> {
    const found = await this.database.query<{
      place_id: string;
      attribute: string;
      origin_key: string;
      offered: unknown;
      run_id: string | null;
    }>(sql`
      select place_id::text as place_id, attribute, origin_key, offered, run_id::text as run_id
        from places.disagreement
       where ${placeIds === undefined}::boolean or place_id = any(${[...(placeIds ?? [])]}::bigint[])
       order by place_id, attribute, origin_key
    `);
    return found.rows.map((row) => ({
      placeId: row.place_id,
      attribute: row.attribute,
      originKey: row.origin_key,
      offered: row.offered,
      runId: row.run_id,
    }));
  }

  /** Queues doubtful pairs; a pair queued or decided before is left as it is. */
  async queue(tx: Transaction, pairs: readonly QueuedPair[]): Promise<number> {
    if (pairs.length === 0) return 0;
    const queued = await tx.query(sql`
      insert into places.doubtful_match
        (source_id, record_id, place_id, area_id, score, evidence, run_id)
      select given.source_id, given.record_id, given.place_id, given.area_id, given.score,
             given.evidence, given.run_id
        from jsonb_to_recordset(${JSON.stringify(
          pairs.map((pair) => ({
            source_id: pair.sourceId,
            record_id: pair.recordId,
            place_id: pair.placeId,
            area_id: pair.areaId,
            score: pair.score,
            evidence: pair.evidence,
            run_id: pair.runId,
          })),
        )}::jsonb) as given(source_id text, record_id text, place_id bigint, area_id text,
                            score integer, evidence jsonb, run_id bigint)
      on conflict (source_id, record_id, place_id) do nothing
    `);
    return queued.rowCount;
  }

  /** The doubtful pairs of the queue, the open ones of an area or of every area, the best first. */
  async doubtful(areaId: string | null): Promise<readonly DoubtfulMatch[]> {
    const found = await this.database.query<{
      source_id: string;
      record_id: string;
      place_id: string;
      area_id: string;
      score: number;
      evidence: PairEvidence;
      state: DoubtfulMatch['state'];
    }>(sql`
      select doubt.source_id, doubt.record_id, doubt.place_id::text as place_id, doubt.area_id,
             doubt.score, doubt.evidence, doubt.state
        from places.doubtful_match doubt
       where doubt.state = 'open' and (${areaId}::text is null or doubt.area_id = ${areaId}::text)
       order by doubt.score desc, doubt.source_id, doubt.record_id, doubt.place_id
    `);
    return found.rows.map((row) => ({
      sourceId: row.source_id,
      recordId: row.record_id,
      placeId: row.place_id,
      areaId: row.area_id,
      score: row.score,
      evidence: row.evidence,
      state: row.state,
    }));
  }

  /**
   * A Curator's decision on a doubtful pair: accepted, the record is linked to
   * the Place by the Curator; rejected, the pair is remembered and not queued
   * or matched again. `false` when the pair is not open in the queue.
   */
  async decide(
    tx: Transaction,
    pair: { readonly sourceId: string; readonly recordId: string; readonly placeId: string },
    decision: 'accepted' | 'rejected',
    curatorId: string | null,
  ): Promise<boolean> {
    const decided = await tx.query(sql`
      update places.doubtful_match
         set state = ${decision}, decided_at = now(), decided_by = ${curatorId}
       where source_id = ${pair.sourceId} and record_id = ${pair.recordId}
         and place_id = ${pair.placeId}::bigint and state = 'open'
    `);
    if (decided.rowCount === 0) return false;
    if (decision === 'accepted') {
      await tx.query(sql`
        insert into places.source_link (source_id, record_id, place_id, linked_by)
        values (${pair.sourceId}, ${pair.recordId}, ${pair.placeId}::bigint, 'curator')
        on conflict (source_id, record_id) do update
           set place_id = excluded.place_id, linked_by = excluded.linked_by, linked_at = now()
      `);
    }
    return true;
  }

  /**
   * The first record of each Place, in one statement for all of them, and the
   * attributes it sets marked as set and last confirmed by it (ADR-0031,
   * points 1 and 4): every attribute of a Place made from a record; of a
   * Place adopted, those its Source agrees with. Answers the record of each
   * Place.
   */
  async writeFirstRecords(
    tx: Transaction,
    records: readonly FirstRecord[],
  ): Promise<ReadonlyMap<string, string>> {
    if (records.length === 0) return new Map();
    const given = JSON.stringify(
      records.map((record) => ({
        place_id: record.placeId,
        subject: { kind: 'created', initial: record.initial, adopted: record.adopted },
        origin: record.origin,
        origin_key: originKeyOf(record.origin),
        evidence: record.evidence,
        run_id: record.runId,
        sets: record.sets,
      })),
    );
    const inserted = await tx.query<{ place_id: string; change_record_id: string }>(sql`
      insert into places.change_record
        (place_id, subject_kind, subject, origin, origin_key, evidence, state, run_id)
      select given.place_id, 'created', given.subject, given.origin, given.origin_key,
             given.evidence, 'applied', given.run_id
        from jsonb_to_recordset(${given}::jsonb)
             as given(place_id bigint, subject jsonb, origin jsonb, origin_key text,
                      evidence jsonb, run_id bigint, sets jsonb)
       order by given.place_id
      returning place_id::text as place_id, change_record_id::text as change_record_id
    `);
    const recordOf = new Map(inserted.rows.map((row) => [row.place_id, row.change_record_id]));
    const sets = JSON.stringify(
      records.map((record) => ({
        place_id: record.placeId,
        record_id: recordOf.get(record.placeId),
        sets: record.sets,
      })),
    );

    await tx.query(sql`
      with given as (
        select given.place_id, given.record_id, array(select jsonb_array_elements_text(given.sets)) as sets
          from jsonb_to_recordset(${sets}::jsonb) as given(place_id bigint, record_id bigint, sets jsonb)
      )
      update places.place place
         set kind_set_by = case when 'kindId' = any(given.sets) then given.record_id else place.kind_set_by end,
             kind_confirmed_by = case when 'kindId' = any(given.sets) then given.record_id else place.kind_confirmed_by end,
             experience_set_by = case when 'experience' = any(given.sets) then given.record_id else place.experience_set_by end,
             experience_confirmed_by = case when 'experience' = any(given.sets) then given.record_id else place.experience_confirmed_by end,
             typical_visit_set_by = case when 'typicalVisitSeconds' = any(given.sets) then given.record_id else place.typical_visit_set_by end,
             typical_visit_confirmed_by = case when 'typicalVisitSeconds' = any(given.sets) then given.record_id else place.typical_visit_confirmed_by end,
             status_set_by = case when 'status' = any(given.sets) then given.record_id else place.status_set_by end,
             status_confirmed_by = case when 'status' = any(given.sets) then given.record_id else place.status_confirmed_by end,
             parent_territory_set_by = case when 'parentTerritoryId' = any(given.sets) then given.record_id else place.parent_territory_set_by end,
             parent_territory_confirmed_by = case when 'parentTerritoryId' = any(given.sets) then given.record_id else place.parent_territory_confirmed_by end,
             manual_set_by = case when 'manual' = any(given.sets) then given.record_id else place.manual_set_by end,
             manual_confirmed_by = case when 'manual' = any(given.sets) then given.record_id else place.manual_confirmed_by end,
             trigger_radius_set_by = case when 'triggerRadiusMeters' = any(given.sets) then given.record_id else place.trigger_radius_set_by end,
             trigger_radius_confirmed_by = case when 'triggerRadiusMeters' = any(given.sets) then given.record_id else place.trigger_radius_confirmed_by end,
             hidden_set_by = case when 'hidden' = any(given.sets) then given.record_id else place.hidden_set_by end,
             hidden_confirmed_by = case when 'hidden' = any(given.sets) then given.record_id else place.hidden_confirmed_by end,
             curator_selected_set_by = case when 'curatorSelected' = any(given.sets) then given.record_id else place.curator_selected_set_by end,
             curator_selected_confirmed_by = case when 'curatorSelected' = any(given.sets) then given.record_id else place.curator_selected_confirmed_by end,
             location_set_by = case when 'location' = any(given.sets) then given.record_id else place.location_set_by end,
             location_confirmed_by = case when 'location' = any(given.sets) then given.record_id else place.location_confirmed_by end,
             boundary_set_by = case when 'boundary' = any(given.sets) then given.record_id else place.boundary_set_by end,
             boundary_confirmed_by = case when 'boundary' = any(given.sets) then given.record_id else place.boundary_confirmed_by end,
             tags_set_by = case when 'tags' = any(given.sets) then given.record_id else place.tags_set_by end,
             tags_confirmed_by = case when 'tags' = any(given.sets) then given.record_id else place.tags_confirmed_by end
        from given
       where place.place_id = given.place_id
    `);
    await tx.query(sql`
      with given as (
        select given.place_id, given.record_id, array(select jsonb_array_elements_text(given.sets)) as sets
          from jsonb_to_recordset(${sets}::jsonb) as given(place_id bigint, record_id bigint, sets jsonb)
      )
      update places.place_access_rules rules
         set opening_hours_set_by = case when 'openingHours' = any(given.sets) then given.record_id else rules.opening_hours_set_by end,
             opening_hours_confirmed_by = case when 'openingHours' = any(given.sets) then given.record_id else rules.opening_hours_confirmed_by end,
             price_set_by = case when 'price' = any(given.sets) then given.record_id else rules.price_set_by end,
             price_confirmed_by = case when 'price' = any(given.sets) then given.record_id else rules.price_confirmed_by end,
             ticket_required_set_by = case when 'ticketRequired' = any(given.sets) then given.record_id else rules.ticket_required_set_by end,
             ticket_required_confirmed_by = case when 'ticketRequired' = any(given.sets) then given.record_id else rules.ticket_required_confirmed_by end
        from given
       where rules.place_id = given.place_id
    `);
    await tx.query(sql`
      with given as (
        select given.place_id, given.record_id, array(select jsonb_array_elements_text(given.sets)) as sets
          from jsonb_to_recordset(${sets}::jsonb) as given(place_id bigint, record_id bigint, sets jsonb)
      )
      update places.place_name named
         set set_by = given.record_id, confirmed_by = given.record_id
        from given
       where named.place_id = given.place_id and ('name:' || named.locale) = any(given.sets)
    `);
    await tx.query(sql`
      with given as (
        select given.place_id, given.record_id, array(select jsonb_array_elements_text(given.sets)) as sets
          from jsonb_to_recordset(${sets}::jsonb) as given(place_id bigint, record_id bigint, sets jsonb)
      )
      update places.place_theme_score scored
         set set_by = given.record_id, confirmed_by = given.record_id
        from given
       where scored.place_id = given.place_id and ('theme:' || scored.theme_id) = any(given.sets)
    `);
    await tx.query(sql`
      with given as (
        select given.place_id, given.record_id, array(select jsonb_array_elements_text(given.sets)) as sets
          from jsonb_to_recordset(${sets}::jsonb) as given(place_id bigint, record_id bigint, sets jsonb)
      )
      update places.place_parking parked
         set set_by = given.record_id, confirmed_by = given.record_id
        from given
       where parked.place_id = given.place_id and ('parking:' || parked.travel_mode) = any(given.sets)
    `);
    await tx.query(sql`
      with given as (
        select given.place_id, given.record_id, array(select jsonb_array_elements_text(given.sets)) as sets
          from jsonb_to_recordset(${sets}::jsonb) as given(place_id bigint, record_id bigint, sets jsonb)
      )
      update places.entrance gate
         set set_by = given.record_id, confirmed_by = given.record_id
        from given
       where gate.territory_id = given.place_id and 'entrances' = any(given.sets)
    `);
    return recordOf;
  }
}

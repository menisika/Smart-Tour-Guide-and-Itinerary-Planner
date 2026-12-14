import {
  attributeChangeOf,
  type AttributeState,
  type ChangeRecord,
  type ChangeRef,
  CONSOLE_HOURS_DAYS,
  type ConsoleArea,
  type ConsoleHistory,
  type ConsoleHours,
  type ConsolePlace,
  type ConsolePlaceRow,
  type ConsolePlaces,
  type ConsolePlacesQuery,
  type KeyPlaceHow,
  type PlaceName,
  type PlaceRef,
  type SourceRecordRef,
  type Undoability,
} from '@promenade/contracts';

import { type Database, sql } from '../../../../platform/database/index.ts';
import type { HoursApi, PlaceReferrers, TerritoriesApi } from '../../places.api.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { stateOfPlace } from '../changes/attributes.ts';
import { recordOf, type RecordRow, referencesIn } from '../changes/sql-change-store.ts';

/**
 * The Source whose figure is shown as a Place's page views: QRank, the views
 * of its Wikidata item's articles over a year (ADR-0030, point 17; ADR-0015,
 * point 7). A Source's identifier, not a city's.
 */
export const VIEWS_SOURCE = 'qrank';

/** How many rows a page of the list holds when the console does not say. */
const DEFAULT_PAGE = 100;

interface RefRow extends RecordRow {
  licence: string | null;
}

/** The day a record's word was read: a Source's day of reading, a check's day, or the day it was written. */
function checkedOnOf(record: ChangeRecord): string {
  const evidence = record.evidence;
  if (evidence.kind === 'source') return evidence.retrievedOn;
  if (evidence.kind === 'freshness-check') return evidence.checkedAt.slice(0, 10);
  return new Date(record.createdAt).toISOString().slice(0, 10);
}

function refOf(record: ChangeRecord, licence: string | null): ChangeRef {
  return {
    recordId: record.recordId,
    origin: record.origin,
    state: record.state,
    at: record.createdAt,
    sourceRecord: record.evidence.kind === 'source' ? record.evidence.recordId : null,
    licence: record.origin.kind === 'source' ? licence : null,
    checkedOn: checkedOnOf(record),
  };
}

/** Text for `like`, with its own wildcards taken literally. */
function likePattern(text: string): string {
  return `%${text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** The date of an instant by the clock of a zone, `YYYY-MM-DD`. */
function dayIn(timeZone: string, instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * What the console reads of the base (S1.3-05): a Place with each attribute
 * traced to its record, the list of a city's Places, the history of a Place
 * with what can be undone, and its hours over two weeks.
 */
export class ConsoleReads {
  constructor(
    private readonly base: PlacesBase,
    private readonly database: Database,
    private readonly hoursApi: HoursApi,
    private readonly territories: TerritoriesApi,
  ) {}

  // ── Shared ─────────────────────────────────────────────────────────────────

  /** Records by their identifiers, each with the licence of the Source of its run, or of the Source's last run. */
  private async refs(
    recordIds: readonly string[],
  ): Promise<Map<string, { record: ChangeRecord; licence: string | null }>> {
    const keys = [...new Set(recordIds.filter((id) => issuedKeyOf(id) !== null))];
    if (keys.length === 0) return new Map();
    const found = await this.database.query<RefRow>(sql`
      select record.change_record_id::text as change_record_id, record.place_id::text as place_id,
             record.subject, record.origin, record.evidence, record.state, record.created_at,
             record.decided_at, record.decided_by, record.undoes::text as undoes,
             record.superseded_by::text as superseded_by, record.run_id::text as run_id,
             coalesce(run.licence, (
               select latest.licence
                 from places.source_run latest
                where latest.source_id = record.origin ->> 'sourceId'
                  and latest.state = 'succeeded'
                order by latest.finished_at desc, latest.run_id desc
                limit 1)) as licence
        from places.change_record record
        left join places.source_run run on run.run_id = record.run_id
       where record.change_record_id = any(${keys}::bigint[])
    `);
    return new Map(
      found.rows.map((row) => [
        row.change_record_id,
        { record: recordOf(row), licence: row.licence },
      ]),
    );
  }

  /** Other Places by their identifiers, with their names and kinds, in the order asked. */
  private async placeRefs(placeIds: readonly string[]): Promise<Map<string, PlaceRef>> {
    const places = await this.base.placesWithIds([...new Set(placeIds)]);
    return new Map(
      places.map((place) => [
        place.placeId,
        {
          placeId: place.placeId,
          kindId: place.kindId,
          names: place.names.map((name) => ({ ...name })),
          location: { latitude: place.location.latitude, longitude: place.location.longitude },
        },
      ]),
    );
  }

  private async areasOfCity(cityId: string): Promise<ConsoleArea[]> {
    const found = await this.database.query<{ area_id: string; opened_to_curator: boolean }>(sql`
      select area_id, opened_to_curator from places.area where city_id = ${cityId} order by area_id
    `);
    const areas: ConsoleArea[] = [];
    for (const row of found.rows) {
      areas.push({
        areaId: row.area_id,
        names: (await this.base.namesOfArea(row.area_id)).map((name) => ({ ...name })),
        openedToCurator: row.opened_to_curator,
      });
    }
    return areas;
  }

  // ── A Place ────────────────────────────────────────────────────────────────

  async place(placeId: string, referrers: PlaceReferrers): Promise<ConsolePlace | null> {
    const key = issuedKeyOf(placeId);
    if (key === null) return null;
    const rows = await this.database.query<{
      merged_into_place_id: string | null;
      removed_at: Date | null;
      key_place: KeyPlaceHow | null;
      area_id: string | null;
      curator_decided: boolean;
    }>(sql`
      select place.merged_into_place_id::text as merged_into_place_id, place.removed_at,
             place.key_place,
             (select area.area_id
                from places.area area
               where ST_Covers(area.boundary, place.location)
               order by ST_Area(area.boundary), area.area_id
               limit 1) as area_id,
             exists (select
                       from places.change_record record
                      where record.place_id = place.place_id
                        and (record.origin_key = 'curator' or record.decided_by is not null))
               as curator_decided
        from places.place place
       where place.place_id = ${key}::bigint
    `);
    const [row] = rows.rows;
    const place = await this.base.findPlace(placeId);
    if (row === undefined || place === null || row.removed_at !== null) return null;

    const entrances = await this.base.listEntrances(placeId);
    const state = stateOfPlace(
      place,
      entrances.map((entrance) => entrance.location),
      row.key_place === null ? null : { how: row.key_place },
    );
    const references = await this.base.referencesOfPlace(placeId);
    if (references === null) return null;
    const keys = [...new Set([...Object.keys(state), 'keyPlace'])].sort();
    const held = keys.map((attribute) => ({
      attribute,
      value: state[attribute] ?? null,
      ...referencesIn(references, attribute),
    }));
    const records = await this.refs(
      held.flatMap((one) => [one.setBy, one.confirmedBy].filter((id): id is string => id !== null)),
    );
    const refOfId = (id: string | null): ChangeRef | null => {
      const found = id === null ? undefined : records.get(id);
      return found === undefined ? null : refOf(found.record, found.licence);
    };
    const attributes: Record<string, AttributeState> = {};
    for (const one of held) {
      attributes[one.attribute] = {
        value: one.value,
        setBy: refOfId(one.setBy),
        confirmedBy: refOfId(one.confirmedBy),
      };
    }

    const nested = await this.database.query<{ place_id: string }>(sql`
      select nested.place_id::text as place_id
        from places.place nested
       where nested.parent_territory_id = ${key}::bigint
         and nested.merged_into_place_id is null
         and nested.removed_at is null
       order by nested.place_id
    `);
    const links = await this.database.query<{
      source_id: string;
      record_id: string;
      linked_by: string;
    }>(sql`
      select source_id, record_id, linked_by
        from places.source_link
       where place_id = ${key}::bigint
       order by source_id, record_id
    `);
    const mergedIn = await this.database.query<{
      place_id: string;
      links: SourceRecordRef[] | null;
    }>(sql`
      select merged.place_id::text as place_id,
             (select record.subject -> 'links'
                from places.change_record record
               where record.place_id = merged.place_id and record.subject_kind = 'merged'
               order by record.change_record_id desc
               limit 1) as links
        from places.place merged
       where merged.merged_into_place_id = ${key}::bigint
       order by merged.place_id
    `);
    const linkKeys = new Set(links.rows.map((link) => `${link.source_id} ${link.record_id}`));
    const refs = await this.placeRefs([
      ...(place.parentTerritoryId === null ? [] : [place.parentTerritoryId]),
      ...nested.rows.map((one) => one.place_id),
      ...(row.merged_into_place_id === null ? [] : [row.merged_into_place_id]),
      ...mergedIn.rows.map((one) => one.place_id),
    ]);
    const city = place.cityId === null ? null : await this.base.findCity(place.cityId);
    const area =
      row.area_id === null
        ? null
        : ((await this.areasOfCity(place.cityId ?? '')).find((one) => one.areaId === row.area_id) ??
          null);
    const referred = await referrers.referredPlaces([placeId]);

    return {
      placeId,
      regionId: place.regionId,
      cityId: place.cityId,
      languages: city === null ? place.names.map((name) => name.locale) : [...city.languages],
      attributes,
      isTerritory: place.boundary !== null,
      flaggedNoEntrance: place.boundary !== null && entrances.length === 0,
      parent: place.parentTerritoryId === null ? null : (refs.get(place.parentTerritoryId) ?? null),
      nested: nested.rows.flatMap((one) => {
        const ref = refs.get(one.place_id);
        return ref === undefined ? [] : [ref];
      }),
      area,
      links: links.rows.map((link) => ({
        sourceId: link.source_id,
        recordId: link.record_id,
        linkedBy: link.linked_by,
      })),
      mergedInto:
        row.merged_into_place_id === null ? null : (refs.get(row.merged_into_place_id) ?? null),
      mergedFrom: mergedIn.rows.flatMap((one) => {
        const ref = refs.get(one.place_id);
        if (ref === undefined) return [];
        const still = (one.links ?? []).filter((link) =>
          linkKeys.has(`${link.sourceId} ${link.recordId}`),
        );
        return [
          {
            place: ref,
            links: still.map((link) => ({ sourceId: link.sourceId, recordId: link.recordId })),
          },
        ];
      }),
      protection: { curatorDecided: row.curator_decided, referred: referred.has(placeId) },
    };
  }

  // ── The list of a city ─────────────────────────────────────────────────────

  async places(cityId: string, query: ConsolePlacesQuery): Promise<ConsolePlaces | null> {
    if ((await this.base.findCity(cityId)) === null) return null;
    const near = query.near === undefined ? null : issuedKeyOf(query.near);
    const q = query.q === undefined ? null : likePattern(query.q);
    const show = query.show ?? 'all';
    const sort = query.sort ?? 'views';
    const within = query.within ?? 1000;

    const found = await this.database.query<{
      place_id: string;
      kind_id: string;
      status: ConsolePlaceRow['status'];
      hidden: boolean;
      curator_selected: boolean;
      latitude: number;
      longitude: number;
      is_territory: boolean;
      names: PlaceName[];
      area_id: string | null;
      nested_count: number;
      entrance_count: number;
      opening_hours: string | null;
      hours_confidence: 'known' | 'unknown' | null;
      views: number | null;
      key_place: KeyPlaceHow | null;
      distance: number | null;
      matching: number;
    }>(sql`
      with city_place as (
        select place.*
          from places.place place
         where place.city_id = ${cityId}
           and place.merged_into_place_id is null
           and place.removed_at is null
      ),
      origin as (
        select place.location from places.place place where place.place_id = ${near}::bigint
      ),
      found as (
        select place.place_id, place.kind_id, place.status, place.hidden, place.curator_selected,
               place.location, place.boundary is not null as is_territory, place.key_place,
               (select count(*)::integer from places.entrance gate
                 where gate.territory_id = place.place_id) as entrance_count,
               (select observed.value
                  from places.popularity_observation observed
                 where observed.place_id = place.place_id
                   and observed.source_id = ${VIEWS_SOURCE}
                   and observed.found
                 order by observed.period desc
                 limit 1) as views,
               (select named.name from places.place_name named
                 where named.place_id = place.place_id
                 order by named.is_local desc, named.locale
                 limit 1) as local_name,
               case when ${near}::bigint is null then null
                    else ST_Distance(place.location::geography,
                                     (select origin.location from origin)::geography) end
                 as distance
          from city_place place
         where (${query.kind ?? null}::text is null or place.kind_id = ${query.kind ?? null})
           and (${query.status ?? null}::text is null or place.status = ${query.status ?? null})
           and (${show}::text <> 'key' or place.key_place is not null)
           and (${show}::text <> 'flagged'
                or (place.boundary is not null
                    and not exists (select from places.entrance gate
                                     where gate.territory_id = place.place_id)))
           and (${query.area ?? null}::text is null
                or exists (select from places.area area
                            where area.area_id = ${query.area ?? null}
                              and ST_Covers(area.boundary, place.location)))
           and (${q}::text is null
                or exists (select from places.place_name named
                            where named.place_id = place.place_id
                              and replace(lower(named.name), 'ё', 'е') like ${q} escape '\\'))
           and (${near}::bigint is null
                or (place.place_id <> ${near}::bigint
                    and ST_DWithin(place.location::geography,
                                   (select origin.location from origin)::geography,
                                   ${within}::float8)))
      )
      select found.place_id::text as place_id, found.kind_id, found.status, found.hidden,
             found.curator_selected, ST_Y(found.location) as latitude,
             ST_X(found.location) as longitude, found.is_territory, found.key_place,
             found.entrance_count, round(found.views)::integer as views,
             round(found.distance)::integer as distance,
             (select coalesce(jsonb_agg(jsonb_build_object(
                       'locale', named.locale, 'name', named.name,
                       'origin', named.origin, 'local', named.is_local)
                       order by named.is_local desc, named.locale), '[]'::jsonb)
                from places.place_name named
               where named.place_id = found.place_id) as names,
             (select area.area_id
                from places.area area
               where ST_Covers(area.boundary, found.location)
               order by ST_Area(area.boundary), area.area_id
               limit 1) as area_id,
             (select count(*)::integer
                from places.place nested
               where nested.parent_territory_id = found.place_id
                 and nested.merged_into_place_id is null
                 and nested.removed_at is null) as nested_count,
             rules.opening_hours, rules.hours_confidence,
             count(*) over ()::integer as matching
        from found
        left join places.place_access_rules rules on rules.place_id = found.place_id
       order by found.distance asc nulls last,
                case when ${sort}::text = 'views' then found.views end desc nulls last,
                found.local_name, found.place_id
       limit ${query.limit ?? DEFAULT_PAGE} offset ${query.offset ?? 0}
    `);

    const counted = await this.database.query<{
      places: number;
      territories: number;
      key_places: number;
      by_views: number;
      by_heritage: number;
      by_curator: number;
      removed_by_curator: number;
      without_entrance: number;
    }>(sql`
      select count(*)::integer as places,
             (count(*) filter (where place.boundary is not null))::integer as territories,
             (count(*) filter (where place.key_place is not null))::integer as key_places,
             (count(*) filter (where place.key_place = 'views'))::integer as by_views,
             (count(*) filter (where place.key_place = 'heritage'))::integer as by_heritage,
             (count(*) filter (where place.key_place = 'curator'))::integer as by_curator,
             (count(*) filter (
                where place.key_place is null
                  and exists (select from places.change_record record
                               where record.change_record_id = place.key_place_set_by
                                 and record.origin_key = 'curator')))::integer
               as removed_by_curator,
             (count(*) filter (
                where place.boundary is not null
                  and not exists (select from places.entrance gate
                                   where gate.territory_id = place.place_id)))::integer
               as without_entrance
        from places.place place
       where place.city_id = ${cityId}
         and place.merged_into_place_id is null
         and place.removed_at is null
    `);
    const [counts] = counted.rows;

    return {
      cityId,
      counts: {
        places: counts?.places ?? 0,
        territories: counts?.territories ?? 0,
        keyPlaces: counts?.key_places ?? 0,
        territoriesWithoutEntrance: counts?.without_entrance ?? 0,
      },
      keyPlaces: {
        views: counts?.by_views ?? 0,
        heritage: counts?.by_heritage ?? 0,
        curator: counts?.by_curator ?? 0,
        removedByCurator: counts?.removed_by_curator ?? 0,
      },
      areas: await this.areasOfCity(cityId),
      kinds: (await this.base.listKinds()).map((kind) => ({
        kindId: kind.kindId,
        role: kind.role,
      })),
      matching: found.rows[0]?.matching ?? 0,
      places: found.rows.map((row) => ({
        placeId: row.place_id,
        kindId: row.kind_id,
        names: row.names,
        status: row.status,
        hidden: row.hidden,
        curatorSelected: row.curator_selected,
        areaId: row.area_id,
        location: { latitude: row.latitude, longitude: row.longitude },
        isTerritory: row.is_territory,
        nestedCount: row.nested_count,
        entranceCount: row.entrance_count,
        flaggedNoEntrance: row.is_territory && row.entrance_count === 0,
        hours:
          row.opening_hours === null || row.hours_confidence === null
            ? null
            : { openingHours: row.opening_hours, confidence: row.hours_confidence },
        views: row.views,
        keyPlace: row.key_place === null ? null : { how: row.key_place },
        distanceMeters: row.distance,
      })),
    };
  }

  // ── History ────────────────────────────────────────────────────────────────

  async history(placeId: string): Promise<ConsoleHistory | null> {
    const key = issuedKeyOf(placeId);
    if (key === null || (await this.base.findPlace(placeId)) === null) return null;
    const found = await this.database.query<{ change_record_id: string }>(sql`
      select record.change_record_id::text as change_record_id
        from places.change_record record
       where record.place_id = ${key}::bigint
          or (record.subject_kind = 'merged' and record.subject ->> 'into' = ${placeId})
          or (record.subject_kind = 'split' and record.subject ->> 'off' = ${placeId})
       order by record.change_record_id
    `);
    const ids = found.rows.map((row) => row.change_record_id);
    const read = await this.refs(ids);
    const entries = ids.flatMap((id) => {
      const one = read.get(id);
      return one === undefined ? [] : [one];
    });
    const own = entries.map((entry) => entry.record).filter((record) => record.placeId === placeId);

    const undoOf = (record: ChangeRecord): Undoability => {
      const change = attributeChangeOf(record.subject);
      if (change === null || record.placeId !== placeId) {
        return { allowed: false, reason: 'not-a-change', later: null };
      }
      if (record.state !== 'applied' && record.state !== 'accepted') {
        return { allowed: false, reason: 'not-applied', later: null };
      }
      const later = own.find(
        (other) =>
          Number(other.recordId) > Number(record.recordId) &&
          (other.state === 'applied' || other.state === 'accepted') &&
          attributeChangeOf(other.subject)?.attribute === change.attribute,
      );
      return later === undefined
        ? { allowed: true }
        : {
            allowed: false,
            reason: 'changed-since',
            later: { recordId: later.recordId, at: later.createdAt },
          };
    };

    const named = new Set<string>();
    for (const { record } of entries) {
      if (record.placeId !== placeId) named.add(record.placeId);
      if (record.subject.kind === 'merged') named.add(record.subject.into);
      if (record.subject.kind === 'split') named.add(record.subject.off);
    }
    named.delete(placeId);

    return {
      placeId,
      entries: entries.map(({ record, licence }) => ({
        record,
        licence: record.origin.kind === 'source' ? licence : null,
        undo: undoOf(record),
      })),
      places: [...(await this.placeRefs([...named])).values()],
    };
  }

  // ── Hours ──────────────────────────────────────────────────────────────────

  async hours(
    placeId: string,
    query: { readonly openingHours?: string; readonly firstDay?: string },
    now: Date,
  ): Promise<ConsoleHours | null> {
    const place = await this.base.findPlace(placeId);
    if (place === null) return null;
    const city = place.cityId === null ? null : await this.base.findCity(place.cityId);
    const firstDay = query.firstDay ?? dayIn(city?.timeZone ?? 'UTC', now);
    const horizon = { firstDay, days: CONSOLE_HOURS_DAYS };
    const proposed = query.openingHours !== undefined;
    const own =
      query.openingHours === undefined || query.openingHours.trim() === ''
        ? null
        : { openingHours: query.openingHours.trim(), hoursConfidence: 'known' as const };
    const resolved = proposed
      ? await this.hoursApi.resolveHoursWith(placeId, horizon, own)
      : await this.hoursApi.resolveHours(placeId, horizon);
    const combined = await this.territories.combinedAccessRules(placeId);
    if (resolved === null || combined === null) return null;
    const refs = await this.placeRefs(combined.levels.map((level) => level.placeId));

    return {
      placeId,
      timeZone: city?.timeZone ?? null,
      firstDay,
      days: CONSOLE_HOURS_DAYS,
      proposed,
      confidence: resolved.confidence,
      intervals: resolved.intervals === null ? null : resolved.intervals.map((one) => ({ ...one })),
      warnsOfUnknownHours: resolved.warnsOfUnknownHours,
      levels: combined.levels.flatMap((level, index) => {
        const ref = refs.get(level.placeId);
        if (ref === undefined) return [];
        const rules = index === 0 && proposed ? own : level.rules;
        return [
          {
            place: ref,
            openingHours: rules?.openingHours ?? null,
            confidence: rules === null ? null : rules.hoursConfidence,
          },
        ];
      }),
    };
  }

  async placeOfRecord(recordId: string): Promise<string | null> {
    const key = issuedKeyOf(recordId);
    if (key === null) return null;
    const found = await this.database.query<{ place_id: string }>(sql`
      select place_id::text as place_id
        from places.change_record
       where change_record_id = ${key}::bigint and subject is not null
    `);
    return found.rows[0]?.place_id ?? null;
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { accessRulesSchema } from '@promenade/contracts';

import { Database, sql, type Transaction } from '../../../../platform/database/index.ts';
import type { AccessLevel, CombinedAccessRules, TerritoriesApi } from '../../places.api.ts';
import { issuedKeyOf } from '../base/place-key.ts';
import { combineAccessRules } from './combine-access-rules.ts';

interface LevelRow {
  place_id: string;
  has_rules: boolean;
  opening_hours: string | null;
  hours_confidence: string | null;
  price_amount_minor: number | null;
  price_currency: string | null;
  ticket_required: boolean | null;
}

function levelOf(row: LevelRow): AccessLevel {
  if (!row.has_rules) return { placeId: row.place_id, rules: null };

  return {
    placeId: row.place_id,
    rules: accessRulesSchema.parse({
      openingHours: row.opening_hours,
      hoursConfidence: row.hours_confidence,
      price:
        row.price_amount_minor === null
          ? null
          : { amountMinor: row.price_amount_minor, currency: row.price_currency },
      ticketRequired: row.ticket_required,
    }),
  };
}

/**
 * The tree of Territories (`PLC-2`, `PLC-3`; specification §3.2 and the edge
 * cases of §4.3): who contains whom, and what that means for access.
 *
 * A Territory is a Place with a boundary. The tree is kept in the base as the
 * parent of each Place, computed here from the boundaries; everything else is
 * read from that.
 *
 * It knows no city: a city is the identifier it is handed, and the tree of
 * one city never reaches into another.
 */
@Injectable()
export class Territories implements TerritoriesApi {
  constructor(@Inject(Database) private readonly database: Database) {}

  /**
   * Gives every Place of the city its parent: the smallest Territory of the
   * city that contains it.
   *
   * - **Contains.** A point is contained when it lies in the Territory or on
   *   its boundary. A Territory is contained when its whole boundary is: one
   *   that straddles the edge of another is not inside it, since it can be
   *   reached without entering the other.
   * - **Smallest** is by the area on the ground. Of two Territories of the
   *   same area the one with the smaller identifier counts as the smaller.
   *   That order is total, and the parent of a Territory is always greater in
   *   it than the Territory, so the parents form a tree whatever the
   *   boundaries — two Territories drawn on the same ground included: the
   *   one with the smaller identifier lies inside the other.
   * - **A stated parent is not kept.** The parent of every Place of the city
   *   is what the boundaries say now, also where that is none.
   * - **Each change of parent is a change record** (S1.3-04; ADR-0031,
   *   point 1), derived by the rule of the tree and applied: the parent is
   *   then set and last confirmed by it.
   *
   * The result depends on the boundaries and the identifiers alone, never on
   * the order the Places are met in.
   */
  async assignParents(tx: Transaction, cityId: string): Promise<number> {
    const assigned = await tx.query(sql`
      with territory as (
        select place.place_id,
               place.boundary,
               ST_Area(place.boundary::geography) as area
          from places.place place
         where place.city_id = ${cityId}
           and place.boundary is not null
           and place.merged_into_place_id is null
           and place.removed_at is null
      ),
      computed as (
        select place.place_id,
               (select territory.place_id
                  from territory
                 where territory.place_id <> place.place_id
                   and case
                         when place.boundary is null
                           then ST_Covers(territory.boundary, place.location)
                         else ST_Covers(territory.boundary, place.boundary)
                              and (territory.area, territory.place_id)
                                  > (ST_Area(place.boundary::geography), place.place_id)
                       end
                 order by territory.area, territory.place_id
                 limit 1) as parent_territory_id
          from places.place place
         where place.city_id = ${cityId}
           and place.merged_into_place_id is null
           and place.removed_at is null
      ),
      changed as (
        select place.place_id,
               place.parent_territory_id as before,
               computed.parent_territory_id as after
          from places.place place
          join computed on computed.place_id = place.place_id
         where place.parent_territory_id is distinct from computed.parent_territory_id
      ),
      recorded as (
        insert into places.change_record
          (place_id, subject_kind, attribute, subject, origin, origin_key, evidence, state)
        select changed.place_id,
               'attribute',
               'parentTerritoryId',
               jsonb_build_object(
                 'kind', 'attribute',
                 'attribute', 'parentTerritoryId',
                 'from', changed.before::text,
                 'to', changed.after::text),
               '{"kind": "derived", "rule": "tree"}'::jsonb,
               'derived:tree',
               jsonb_build_object(
                 'kind', 'derived',
                 'from', case when changed.after is null then '[]'::jsonb
                              else jsonb_build_array(changed.after::text) end),
               'applied'
          from changed
         order by changed.place_id
        returning change_record_id, place_id
      )
      update places.place place
         set parent_territory_id = changed.after,
             parent_territory_set_by = recorded.change_record_id,
             parent_territory_confirmed_by = recorded.change_record_id
        from changed
        join recorded on recorded.place_id = changed.place_id
       where place.place_id = changed.place_id
    `);

    return assigned.rowCount;
  }

  /**
   * The Territories of the city with no known Entrance, for the Curator.
   *
   * Such a Territory is open on all sides: nothing here waits for an Entrance.
   * It is the parent of the Places inside it and its Access Rules bind them
   * like those of any other; only the way in is not known, and whoever needs
   * one may take any point of its boundary.
   */
  async territoriesWithoutEntrance(cityId: string): Promise<readonly string[]> {
    const found = await this.database.query<{ place_id: string }>(sql`
      select place.place_id
        from places.place place
       where place.city_id = ${cityId}
         and place.boundary is not null
         and place.merged_into_place_id is null
         and place.removed_at is null
         and not exists (
               select
                 from places.entrance entrance
                where entrance.territory_id = place.place_id)
       order by place.place_id
    `);

    return found.rows.map((row) => row.place_id);
  }

  /**
   * The Access Rules that bind a Place: its own and those of every Territory
   * above it, following the parents the base holds. Inside a unit of work it
   * sees the parents that unit has just computed.
   *
   * Parents computed by {@link assignParents} form a tree. Should parents
   * written some other way form a ring, the walk ends where it would meet a
   * level a second time.
   */
  async combinedAccessRules(placeId: string): Promise<CombinedAccessRules | null> {
    const key = issuedKeyOf(placeId);
    if (key === null) return null;

    const found = await this.database.query<LevelRow>(sql`
      with recursive chain as (
        select place.place_id,
               place.parent_territory_id,
               0 as depth,
               array[place.place_id] as met
          from places.place place
         where place.place_id = ${key}::bigint
        union all
        select parent.place_id,
               parent.parent_territory_id,
               chain.depth + 1,
               chain.met || parent.place_id
          from chain
          join places.place parent on parent.place_id = chain.parent_territory_id
         where parent.place_id <> all (chain.met)
      )
      select chain.place_id,
             rules.place_id is not null as has_rules,
             rules.opening_hours,
             rules.hours_confidence,
             rules.price_amount_minor,
             rules.price_currency,
             rules.ticket_required
        from chain
        left join places.place_access_rules rules on rules.place_id = chain.place_id
       order by chain.depth
    `);
    const [own, ...above] = found.rows.map(levelOf);

    return own === undefined ? null : combineAccessRules([own, ...above]);
  }

  /**
   * The nested Places of the city that are not stops of a Route: those marked
   * manual, which positioning cannot be relied on to find (specification
   * §3.2; the rule for one Place is `isRejectedAsStop`). They stay in the base
   * as they are. In ascending order of Place identifier.
   */
  async nestedPlacesRejectedAsStops(cityId: string): Promise<readonly string[]> {
    const found = await this.database.query<{ place_id: string }>(sql`
      select place.place_id
        from places.place place
       where place.city_id = ${cityId}
         and place.parent_territory_id is not null
         and place.manual
         and place.merged_into_place_id is null
         and place.removed_at is null
       order by place.place_id
    `);

    return found.rows.map((row) => row.place_id);
  }
}

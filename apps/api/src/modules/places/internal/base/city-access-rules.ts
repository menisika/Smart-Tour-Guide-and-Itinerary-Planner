import { accessRulesSchema } from '@promenade/contracts';

import { type Queryable, sql } from '../../../../platform/database/index.ts';
import type { AccessLevel, CombinedAccessRules } from '../../places.api.ts';
import { combineAccessRules } from '../territories/combine-access-rules.ts';

interface CityLevelRow {
  /** The Place whose levels these are. */
  bound_id: string;
  /** The level: the Place itself, or a Territory above it. */
  place_id: string;
  has_rules: boolean;
  opening_hours: string | null;
  hours_confidence: string | null;
  price_amount_minor: number | null;
  price_currency: string | null;
  ticket_required: boolean | null;
}

function levelOf(row: CityLevelRow): AccessLevel {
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
 * The Access Rules that bind every Place of a city, in one query (S1.1-10; a
 * proposal of S1.1-02): for each Place its own rules and those of every
 * Territory above it, the nearest first, combined as
 * `TerritoriesApi.combinedAccessRules` combines them for one Place — so the
 * two agree Place by Place, and a city of thousands of Places costs one
 * statement instead of one per Place.
 *
 * It follows the parents the base holds. Should parents written some other
 * way form a ring, the walk ends where it would meet a level a second time,
 * as the walk for one Place does. A city the base does not hold has no Places
 * and gives an empty map.
 */
export async function combinedAccessRulesOfCity(
  queryable: Queryable,
  cityId: string,
): Promise<ReadonlyMap<string, CombinedAccessRules>> {
  const found = await queryable.query<CityLevelRow>(sql`
    with recursive chain as (
      select place.place_id as bound_id,
             place.place_id,
             place.parent_territory_id,
             0 as depth,
             array[place.place_id] as met
        from places.place place
       where place.city_id = ${cityId}
         and place.merged_into_place_id is null
         and place.removed_at is null
      union all
      select chain.bound_id,
             parent.place_id,
             parent.parent_territory_id,
             chain.depth + 1,
             chain.met || parent.place_id
        from chain
        join places.place parent on parent.place_id = chain.parent_territory_id
       where parent.place_id <> all (chain.met)
    )
    select chain.bound_id,
           chain.place_id,
           rules.place_id is not null as has_rules,
           rules.opening_hours,
           rules.hours_confidence,
           rules.price_amount_minor,
           rules.price_currency,
           rules.ticket_required
      from chain
      left join places.place_access_rules rules on rules.place_id = chain.place_id
     order by chain.bound_id, chain.depth
  `);

  const levelsOf = new Map<string, AccessLevel[]>();
  for (const row of found.rows) {
    const levels = levelsOf.get(row.bound_id) ?? [];
    levels.push(levelOf(row));
    levelsOf.set(row.bound_id, levels);
  }

  const combined = new Map<string, CombinedAccessRules>();
  for (const [placeId, [own, ...above]] of levelsOf) {
    // The first level of a Place is the Place itself, which the walk always starts from.
    if (own !== undefined) combined.set(placeId, combineAccessRules([own, ...above]));
  }
  return combined;
}

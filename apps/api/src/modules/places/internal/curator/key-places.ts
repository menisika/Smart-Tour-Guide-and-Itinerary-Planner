import type { AttributeValue, KeyPlaceHow } from '@promenade/contracts';

import { type Database, sql, type UnitOfWork } from '../../../../platform/database/index.ts';
import type { KeyPlacesApi, KeyPlacesReport } from '../../places.api.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { sameValue, valueIn } from '../changes/attributes.ts';
import { ChangeRecords } from '../changes/change-records.ts';
import { SqlChangeStore } from '../changes/sql-change-store.ts';
import { VIEWS_SOURCE } from './console-reads.ts';

/** The Source whose heritage category seeds the list (ADR-0015, point 7). A Source's identifier, not a city's. */
export const HERITAGE_SOURCE = 'wikidata-heritage';

/**
 * How the list of Key Places is seeded: settings, not code, so that a city
 * that wants more or fewer is a change of these numbers.
 *
 * - By page views, the Places of the city that are stops, the most read
 *   first: `viewsPerMille` of them, and never fewer than `viewsAtLeast`.
 * - By heritage, every one whose level is at least `heritageAtLeast` — on
 *   the levels of `popularity-config.ts`: 5 the world list, 4 international,
 *   3 national. National and above are "the highest heritage categories".
 */
export interface KeyPlaceSeedSettings {
  readonly viewsPerMille: number;
  readonly viewsAtLeast: number;
  readonly heritageAtLeast: number;
}

/**
 * The starting values: one Place in fifty of the city's stops by its views,
 * at least five, and every one of national heritage or above. For the first
 * city, about 150 by views among 7 600 Places, beside those its register
 * lists; for the fixed town, the five Places read most.
 */
export const defaultKeyPlaceSeed: KeyPlaceSeedSettings = {
  viewsPerMille: 20,
  viewsAtLeast: 5,
  heritageAtLeast: 3,
};

interface Candidate {
  place_id: string;
  views: number | null;
  views_period: string | null;
  heritage: number | null;
  heritage_period: string | null;
}

/**
 * Seeds the list of Key Places of a city (ADR-0030, points 17 and 20) as the
 * last readings of its Sources of popularity say, through change records
 * derived by the rule `key-places`: a Place the rule puts on the list or
 * takes off it is a record applied without a person, which names what it was
 * derived from. A Curator's addition or removal outranks the rule, which
 * leaves such a Place as the Curator left it (ADR-0030, point 3).
 *
 * A Place whose place on the list does not change gets no record, so a city
 * whose readings did not move is seeded again with nothing written.
 */
export class KeyPlaces implements KeyPlacesApi {
  constructor(
    private readonly base: PlacesBase,
    private readonly database: Database,
    private readonly unitOfWork: UnitOfWork,
    private readonly settings: KeyPlaceSeedSettings = defaultKeyPlaceSeed,
  ) {}

  async seedKeyPlaces(cityId: string): Promise<KeyPlacesReport> {
    const found = await this.database.query<Candidate & { is_stop: boolean }>(sql`
      with city_place as (
        select place.place_id, place.kind_id, place.hidden, place.status
          from places.place place
         where place.city_id = ${cityId}
           and place.merged_into_place_id is null
           and place.removed_at is null
      )
      select place.place_id::text as place_id,
             kind.route_role = 'stop' and not place.hidden and place.status <> 'permanently-closed'
               as is_stop,
             views.value as views, views.period as views_period,
             heritage.value as heritage, heritage.period as heritage_period
        from city_place place
        join places.place_kind kind on kind.kind_id = place.kind_id
        left join lateral (
          select observed.value, observed.period
            from places.popularity_observation observed
           where observed.place_id = place.place_id
             and observed.source_id = ${VIEWS_SOURCE}
             and observed.found
           order by observed.period desc
           limit 1
        ) views on true
        left join lateral (
          select observed.value, observed.period
            from places.popularity_observation observed
           where observed.place_id = place.place_id
             and observed.source_id = ${HERITAGE_SOURCE}
             and observed.found
           order by observed.period desc
           limit 1
        ) heritage on true
       order by place.place_id
    `);
    const stops = found.rows.filter((row) => row.is_stop);
    const byViews = stops
      .filter((row) => (row.views ?? 0) > 0)
      .sort((a, b) => (b.views ?? 0) - (a.views ?? 0) || Number(a.place_id) - Number(b.place_id));
    const viewsCount = Math.max(
      this.settings.viewsAtLeast,
      Math.ceil((stops.length * this.settings.viewsPerMille) / 1000),
    );
    // A Place on both counts is on the list by its heritage: a category stays
    // from one month to the next, where page views move, so the reason a
    // Place is on the list does not change with every reading of them.
    const how = new Map<string, KeyPlaceHow>();
    for (const row of stops) {
      if ((row.heritage ?? 0) >= this.settings.heritageAtLeast) how.set(row.place_id, 'heritage');
    }
    for (const row of byViews.slice(0, viewsCount)) {
      if (!how.has(row.place_id)) how.set(row.place_id, 'views');
    }

    let changed = 0;
    let keptForCurator = 0;
    await this.unitOfWork.run(async (tx) => {
      const store = new SqlChangeStore(tx, this.base);
      const records = new ChangeRecords(store);
      for (const row of found.rows) {
        const wanted = how.get(row.place_id);
        const value: AttributeValue = wanted === undefined ? null : { how: wanted };
        const state = await store.stateOf(row.place_id);
        if (state === null || sameValue(valueIn(state, 'keyPlace'), value)) continue;
        const from = [
          ...(row.views_period === null ? [] : [`${VIEWS_SOURCE}:${row.views_period}`]),
          ...(row.heritage_period === null ? [] : [`${HERITAGE_SOURCE}:${row.heritage_period}`]),
        ];
        const outcome = await records.offer(
          row.place_id,
          'keyPlace',
          value,
          { kind: 'derived', rule: 'key-places' },
          { kind: 'derived', from },
          {
            place: { protected: false, openedArea: false },
            // The Curator's list is the Curator's: the rule never changes what a Curator set.
            decide: (situation) => (situation.setBy?.byCurator === true ? 'keep' : 'apply'),
          },
        );
        if (outcome === 'applied') changed += 1;
        if (outcome === 'kept') keptForCurator += 1;
      }
    });

    const counted = await this.database.query<{ how: KeyPlaceHow; places: number }>(sql`
      select key_place as how, count(*)::integer as places
        from places.place
       where city_id = ${cityId}
         and key_place is not null
         and merged_into_place_id is null
         and removed_at is null
       group by key_place
    `);
    const onList = { views: 0, heritage: 0, curator: 0 };
    for (const row of counted.rows) onList[row.how] = row.places;
    return { cityId, onList, changed, keptForCurator };
  }
}

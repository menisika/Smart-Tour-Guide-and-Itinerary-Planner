import { Inject, Injectable } from '@nestjs/common';

import { Database, sql } from '../../../../platform/database/index.ts';
import {
  type PopularityCityName,
  type PopularityPlace,
  wikidataItemOf,
} from './popularity-source.ts';

/** What a run of popularity reads of a city from the base. */
export interface PopularityPlaces {
  /** Every Place of the city, in ascending order of identifier. */
  placesOf(cityId: string): Promise<readonly PopularityPlace[]>;
  /** The names of the city, in ascending order of language. */
  namesOf(cityId: string): Promise<readonly PopularityCityName[]>;
}

export const POPULARITY_PLACES = Symbol('PopularityPlaces');

interface PlaceRow {
  readonly place_id: string;
  readonly kind_id: string;
  readonly tags: Record<string, unknown>;
  readonly latitude: number;
  readonly longitude: number;
  readonly names: readonly string[];
  readonly area_ids: readonly string[];
}

/**
 * The Places of a city with their kind, the areas that cover them, their tags
 * — the Wikidata item among them — their position and their names, in one
 * statement.
 */
@Injectable()
export class SqlPopularityPlaces implements PopularityPlaces {
  constructor(@Inject(Database) private readonly database: Database) {}

  async placesOf(cityId: string): Promise<readonly PopularityPlace[]> {
    const found = await this.database.query<PlaceRow>(sql`
      select place.place_id::text as place_id,
             place.kind_id,
             place.tags,
             ST_Y(place.location) as latitude,
             ST_X(place.location) as longitude,
             (select coalesce(jsonb_agg(named.name order by named.locale), '[]'::jsonb)
                from places.place_name named
               where named.place_id = place.place_id) as names,
             (select coalesce(jsonb_agg(area.area_id order by area.area_id), '[]'::jsonb)
                from places.area area
               where ST_Covers(area.boundary, place.location)) as area_ids
        from places.place place
       where place.city_id = ${cityId}
         and place.merged_into_place_id is null
         and place.removed_at is null
       order by place.place_id
    `);
    return found.rows.map((row) => {
      const tags = textTagsOf(row.tags);
      return {
        placeId: row.place_id,
        kindId: row.kind_id,
        areaIds: row.area_ids,
        wikidataItem: wikidataItemOf(tags),
        tags,
        location: { latitude: row.latitude, longitude: row.longitude },
        names: row.names,
      };
    });
  }

  async namesOf(cityId: string): Promise<readonly PopularityCityName[]> {
    const found = await this.database.query<{ locale: string; name: string }>(sql`
      select locale, name from places.city_name where city_id = ${cityId} order by locale
    `);
    return found.rows.map((row) => ({ locale: row.locale, name: row.name }));
  }
}

/** The tags whose value is text; anything else a source wrote is left out. */
function textTagsOf(tags: Record<string, unknown>): Record<string, string> {
  const text: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags)) {
    if (typeof value === 'string') text[key] = value;
  }
  return text;
}

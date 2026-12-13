import { Inject, Injectable } from '@nestjs/common';

import { Database, sql } from '../../../../platform/database/index.ts';

/**
 * Which Places the Routes people keep refer to (S1.3-04; ADR-0030, point 2):
 * a saved Route version, a copy — a version of its own — and a Route Page,
 * which shows the versions of a Route. Such a Place is protected: no job
 * merges, splits or removes it, or changes what or where it is, without a
 * Curator. The Routes only offered, kept with their request in
 * `planning.route_request`, protect nothing: they name nearly every Place of
 * a city, which a job could then never close.
 *
 * It answers as `PlaceReferrers` of the places module asks; the job that
 * gathers the base hands it over, so neither module imports the other here.
 */
@Injectable()
export class RoutePlaceReferences {
  constructor(@Inject(Database) private readonly database: Database) {}

  async referredPlaces(placeIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (placeIds.length === 0) return new Set();
    const found = await this.database.query<{ place_id: string }>(sql`
      select distinct named.place ->> 'placeId' as place_id
        from planning.route_version version
        cross join lateral jsonb_array_elements(
          coalesce(version.version -> 'places', '[]'::jsonb)) as named(place)
       where named.place ->> 'placeId' = any(${[...placeIds]}::text[])
    `);
    return new Set(found.rows.map((row) => row.place_id));
  }
}

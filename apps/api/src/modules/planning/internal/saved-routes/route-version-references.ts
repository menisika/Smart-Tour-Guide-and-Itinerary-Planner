import { Inject, Injectable } from '@nestjs/common';

import { Database, sql } from '../../../../platform/database/index.ts';

/**
 * Which versions of a city the Routes people keep refer to (S1.3-07): the
 * retention of versions of the places module keeps every one of them, so
 * that a Route saved or copied before a refresh stays editable on the
 * version it was planned on.
 *
 * - **A saved Route version, and a copy** — a version of its own — names the
 *   version of the city in what it was planned with, and in the problem its
 *   edits are computed with; a rebuild moves it onto a later one.
 * - **An edit the server computed** and keeps for a device to adopt
 *   (`planning.route_edit`) names the version it was computed on.
 * - **The stored request of a Route Page** — of any version of a Route, whose
 *   page shows its versions, and of a copy — names the version it was planned on.
 *
 * The Routes only offered, kept with their request, refer to nothing: they
 * would hold every version a city ever had.
 *
 * It answers as `CityVersionReferrers` of the places module asks; the job of
 * the daily refresh hands it over, so neither module imports the other here.
 */
@Injectable()
export class RouteVersionReferences {
  constructor(@Inject(Database) private readonly database: Database) {}

  async referredVersions(cityId: string): Promise<ReadonlySet<string>> {
    const found = await this.database.query<{ version_id: string | null }>(sql`
      select version.version -> 'versions' -> 'cityVersion' ->> 'versionId' as version_id
        from planning.route_version version
       where version.version -> 'versions' -> 'cityVersion' ->> 'cityId' = ${cityId}
      union
      select version.version -> 'travel' -> 'problem' -> 'versions' -> 'cityVersion' ->> 'versionId'
        from planning.route_version version
       where version.version -> 'travel' -> 'problem' -> 'versions' -> 'cityVersion' ->> 'cityId' = ${cityId}
      union
      select edit.edited -> 'travel' -> 'problem' -> 'versions' -> 'cityVersion' ->> 'versionId'
        from planning.route_edit edit
       where edit.edited -> 'travel' -> 'problem' -> 'versions' -> 'cityVersion' ->> 'cityId' = ${cityId}
      union
      select edit.edited -> 'versions' -> 'cityVersion' ->> 'versionId'
        from planning.route_edit edit
       where edit.edited -> 'versions' -> 'cityVersion' ->> 'cityId' = ${cityId}
      union
      select request.city_version_id
        from planning.route_request request
       where request.city_id = ${cityId}
         and exists (
           select 1 from planning.route_version version
            where version.request_id = request.request_id)
    `);
    return new Set(found.rows.flatMap((row) => (row.version_id === null ? [] : [row.version_id])));
  }
}

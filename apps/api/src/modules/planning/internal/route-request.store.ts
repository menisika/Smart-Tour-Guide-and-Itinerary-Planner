import { Injectable } from '@nestjs/common';
import type {
  PlannedRoute,
  RouteEditGround,
  RoutePlace,
  RouteRequest,
  RouteResponse,
  WalkingLine,
} from '@promenade/contracts';

import {
  Database,
  type Queryable,
  sql,
  type Transaction,
} from '../../../platform/database/index.ts';
import type { StoredRouteRequest } from '../planning.api.ts';
import type { PlanningSettings } from './planning.settings.ts';

interface RequestRow {
  request_id: string;
  city_id: string;
  city_version_id: string;
  score_versions: string[];
  planner_config_id: string;
  request: RouteRequest;
  settings: PlanningSettings;
  start_at: string;
  outcome: StoredRouteRequest['outcome'];
  prepare_millis: number | null;
  plan_millis: number | null;
  total_millis: number | null;
}

interface RouteRow {
  option_number: number;
  route: PlannedRoute;
  leg_lines: WalkingLine[];
  checked_at: string;
  places: RoutePlace[] | null;
  breaks: RouteResponse['breaks'] | null;
  travel: RouteEditGround | null;
}

/**
 * The Route requests the module has answered, each with the Routes it
 * offered: the tables `planning.route_request` and `planning.offered_route`
 * (specification §3.4).
 */
@Injectable()
export class RouteRequestStore {
  constructor(private readonly database: Database) {}

  /** Writes a request and its Routes, in the unit of work that counts the request. */
  async insert(tx: Transaction, stored: StoredRouteRequest): Promise<void> {
    const { versions } = stored;
    await tx.query(sql`
      insert into planning.route_request
        (request_id, city_id, city_version_id, score_versions, planner_config_id,
         request, settings, start_at, outcome, prepare_millis, plan_millis, total_millis)
      values (${stored.requestId}, ${versions.cityVersion.cityId},
              ${versions.cityVersion.versionId}, ${JSON.stringify(versions.scoreVersions)}::jsonb,
              ${versions.plannerConfigId}, ${JSON.stringify(stored.request)}::jsonb,
              ${JSON.stringify(stored.settings)}::jsonb, ${stored.startAt}, ${stored.outcome},
              ${stored.timings?.prepareMillis ?? null}, ${stored.timings?.planMillis ?? null},
              ${stored.timings?.totalMillis ?? null})`);
    if (stored.routes.length === 0) return;

    const routes = JSON.stringify(
      stored.routes.map((offered) => ({
        option_number: offered.optionNumber,
        route: offered.route,
        leg_lines: offered.legLines,
        checked_at: offered.checkedAt,
        places: offered.places,
        breaks: offered.breaks,
        travel: offered.travel,
      })),
    );
    await tx.query(sql`
      insert into planning.offered_route
        (request_id, option_number, route, leg_lines, checked_at, places, breaks, travel)
      select ${stored.requestId}::uuid, given.option_number, given.route, given.leg_lines,
             to_timestamp(given.checked_at), given.places, given.breaks, given.travel
        from jsonb_to_recordset(${routes}::jsonb)
          as given(option_number integer, route jsonb, leg_lines jsonb, checked_at bigint,
                   places jsonb, breaks jsonb, travel jsonb)`);
  }

  /** True when a request of this identifier is stored, read through `on`. */
  async exists(on: Queryable, requestId: string): Promise<boolean> {
    const found = await on.query(sql`
      select 1 from planning.route_request where request_id = ${requestId}`);
    return found.rows.length > 0;
  }

  async read(requestId: string): Promise<StoredRouteRequest | null> {
    const requests = await this.database.query<RequestRow>(sql`
      select request_id, city_id, city_version_id, score_versions, planner_config_id,
             request, settings, start_at, outcome, prepare_millis, plan_millis, total_millis
        from planning.route_request
       where request_id = ${requestId}`);
    const [row] = requests.rows;
    if (row === undefined) return null;

    const routes = await this.database.query<RouteRow>(sql`
      select option_number, route, leg_lines,
             extract(epoch from checked_at)::bigint as checked_at, places, breaks, travel
        from planning.offered_route
       where request_id = ${requestId}
       order by option_number`);

    return {
      requestId: row.request_id,
      versions: {
        cityVersion: { cityId: row.city_id, versionId: row.city_version_id },
        scoreVersions: row.score_versions,
        plannerConfigId: row.planner_config_id,
      },
      request: row.request,
      settings: row.settings,
      // A `bigint` arrives as text; an instant is far below what a number holds exactly.
      startAt: Number(row.start_at),
      outcome: row.outcome,
      routes: routes.rows.map((offered) => ({
        optionNumber: offered.option_number,
        route: offered.route,
        legLines: offered.leg_lines,
        checkedAt: Number(offered.checked_at),
        places: offered.places,
        breaks: offered.breaks,
        travel: offered.travel,
      })),
      timings:
        row.prepare_millis === null || row.plan_millis === null || row.total_millis === null
          ? null
          : {
              prepareMillis: row.prepare_millis,
              planMillis: row.plan_millis,
              totalMillis: row.total_millis,
            },
    };
  }
}

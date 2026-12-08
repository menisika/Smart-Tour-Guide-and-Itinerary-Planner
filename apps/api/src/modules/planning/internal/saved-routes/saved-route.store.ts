import { Injectable } from '@nestjs/common';
import type {
  PlannedRoute,
  RouteEditGround,
  RoutePlace,
  RouteRequest,
  RouteResponse,
  RouteVersion,
  RouteVersionLineage,
  RouteVersionSummary,
  WalkingLine,
} from '@promenade/contracts';

import { type Queryable, sql, type Transaction } from '../../../../platform/database/index.ts';
import type { CollectedRoute, CollectedVersion, OfferedOption } from './route-versions.ts';

/** A Route of a person as it is stored, deleted or not. */
export interface StoredRoute {
  readonly routeId: string;
  readonly savedAt: number;
  readonly deletedAt: number | null;
}

/** A Route as its Route Page finds it: whose it is, its name, and whether it was deleted. */
export interface PagedRoute {
  readonly pageId: string;
  readonly personId: string;
  readonly routeId: string;
  readonly name: string | null;
  readonly deletedAt: number | null;
}

/** Where a stored version stands: its Route and its parent. */
export interface StoredLineage {
  readonly routeId: string;
  readonly versionId: string;
}

interface OptionRow {
  request_id: string;
  city_id: string;
  city_version_id: string;
  score_versions: string[];
  planner_config_id: string;
  request: RouteRequest;
  option_number: number;
  route: PlannedRoute;
  leg_lines: WalkingLine[];
  checked_at: string;
  places: RoutePlace[] | null;
  breaks: RouteResponse['breaks'] | null;
  travel: RouteEditGround | null;
}

interface CollectedRouteRow {
  route_id: string;
  name: string | null;
  saved_at: string;
}

interface CollectedVersionRow {
  route_id: string;
  version_id: string;
  parent_version_id: string | null;
  created_at: string;
  summary: RouteVersionSummary;
}

/**
 * Saved Routes: the tables `planning.route`, `planning.route_version` and
 * `planning.saved_route` (specification §3.4 and §4.6), and the option of a
 * stored request a version is saved from. Every statement names the person:
 * a Route or a version of another person is one that does not exist. The one
 * exception is {@link routeOfPage}: a Route Page is found by its link alone
 * (`EDT-7`), and the address is drawn at random, never chosen by a device.
 *
 * A method that writes takes the transaction of its unit of work; one that
 * reads takes whatever it should read through — that transaction, to see
 * what it has written, or the database.
 */
@Injectable()
export class SavedRouteStore {
  /** The option numbered `optionNumber` of a stored Route request, or `null` when there is none. */
  async offeredOption(
    on: Queryable,
    requestId: string,
    optionNumber: number,
  ): Promise<OfferedOption | null> {
    const found = await on.query<OptionRow>(sql`
      select q.request_id, q.city_id, q.city_version_id, q.score_versions,
             q.planner_config_id, q.request, o.option_number, o.route, o.leg_lines,
             extract(epoch from o.checked_at)::bigint as checked_at, o.places, o.breaks,
             o.travel
        from planning.offered_route o
        join planning.route_request q on q.request_id = o.request_id
       where o.request_id = ${requestId} and o.option_number = ${optionNumber}`);
    const [row] = found.rows;
    if (row === undefined) return null;

    return {
      requestId: row.request_id,
      request: row.request,
      versions: {
        cityVersion: { cityId: row.city_id, versionId: row.city_version_id },
        scoreVersions: row.score_versions,
        plannerConfigId: row.planner_config_id,
      },
      offered: {
        optionNumber: row.option_number,
        route: row.route,
        legLines: row.leg_lines,
        // A `bigint` arrives as text; an instant is far below what a number holds exactly.
        checkedAt: Number(row.checked_at),
        places: row.places,
        breaks: row.breaks,
        travel: row.travel,
      },
    };
  }

  async route(on: Queryable, personId: string, routeId: string): Promise<StoredRoute | null> {
    const found = await on.query<{ saved_at: string; deleted_at: string | null }>(sql`
      select saved_at, deleted_at
        from planning.route
       where person_id = ${personId} and route_id = ${routeId}`);
    const [row] = found.rows;
    if (row === undefined) return null;
    return {
      routeId,
      savedAt: Number(row.saved_at),
      deletedAt: row.deleted_at === null ? null : Number(row.deleted_at),
    };
  }

  /** The Route a version of the person belongs to, or `null` when the person has no such version. */
  async lineage(on: Queryable, personId: string, versionId: string): Promise<StoredLineage | null> {
    const found = await on.query<{ route_id: string }>(sql`
      select route_id
        from planning.route_version
       where person_id = ${personId} and version_id = ${versionId}`);
    const [row] = found.rows;
    return row === undefined ? null : { routeId: row.route_id, versionId };
  }

  /**
   * Creates a Route of the person and puts it in the collection, unless the
   * person already has a Route of that identifier — deleted or not, which is
   * then left as it is. True when it was created.
   */
  async createRoute(
    tx: Transaction,
    personId: string,
    routeId: string,
    savedAt: number,
  ): Promise<boolean> {
    const created = await tx.query(sql`
      insert into planning.route (person_id, route_id, saved_at)
      values (${personId}, ${routeId}, ${savedAt})
      on conflict (person_id, route_id) do nothing`);
    if (created.rowCount === 0) return false;

    await tx.query(sql`
      insert into planning.saved_route (person_id, route_id)
      values (${personId}, ${routeId})
      on conflict (person_id, route_id) do nothing`);
    return true;
  }

  /** Keeps a version of a Route of the person; one already kept is left as it is. */
  async insertVersion(
    tx: Transaction,
    personId: string,
    version: RouteVersion,
    optionNumber: number | null,
    summary: RouteVersionSummary,
  ): Promise<void> {
    await tx.query(sql`
      insert into planning.route_version
        (person_id, version_id, route_id, parent_version_id, created_at, request_id,
         option_number, summary, version)
      values (${personId}, ${version.versionId}, ${version.routeId}, ${version.parentVersionId},
              ${version.createdAt}, ${version.requestId}, ${optionNumber},
              ${JSON.stringify(summary)}::jsonb, ${JSON.stringify(version)}::jsonb)
      on conflict (person_id, version_id) do nothing`);
  }

  /**
   * Names a Route of the person, unless it bears a name given later than
   * `renamedAt`: a rename as late as the name it meets replaces it.
   */
  async rename(
    tx: Transaction,
    personId: string,
    routeId: string,
    name: string | null,
    renamedAt: number,
  ): Promise<void> {
    await tx.query(sql`
      update planning.route
         set name = ${name}, named_at = ${renamedAt}
       where person_id = ${personId} and route_id = ${routeId}
         and (named_at is null or named_at <= ${renamedAt})`);
  }

  /**
   * Takes a Route of the person out of the collection and marks it deleted;
   * the Route and its versions stay. Deleted again, it keeps the time it was
   * first deleted at.
   */
  async remove(
    tx: Transaction,
    personId: string,
    routeId: string,
    deletedAt: number,
  ): Promise<void> {
    await tx.query(sql`
      update planning.route
         set deleted_at = ${deletedAt}
       where person_id = ${personId} and route_id = ${routeId} and deleted_at is null`);
    await tx.query(sql`
      delete from planning.saved_route
       where person_id = ${personId} and route_id = ${routeId}`);
  }

  /**
   * The Routes of the person's collection with the lineage and the summary
   * of each of their versions; only the one Route when `routeId` is given.
   */
  async collection(
    on: Queryable,
    personId: string,
    routeId: string | null = null,
  ): Promise<{ routes: CollectedRoute[]; versions: CollectedVersion[] }> {
    const routes = await on.query<CollectedRouteRow>(sql`
      select r.route_id, r.name, r.saved_at
        from planning.saved_route s
        join planning.route r on r.person_id = s.person_id and r.route_id = s.route_id
       where s.person_id = ${personId}
         and (${routeId}::uuid is null or s.route_id = ${routeId}::uuid)`);
    const versions = await on.query<CollectedVersionRow>(sql`
      select v.route_id, v.version_id, v.parent_version_id, v.created_at, v.summary
        from planning.route_version v
        join planning.saved_route s on s.person_id = v.person_id and s.route_id = v.route_id
       where v.person_id = ${personId}
         and (${routeId}::uuid is null or v.route_id = ${routeId}::uuid)`);

    return {
      routes: routes.rows.map((row) => ({
        routeId: row.route_id,
        name: row.name,
        savedAt: Number(row.saved_at),
      })),
      versions: versions.rows.map((row) => ({
        routeId: row.route_id,
        versionId: row.version_id,
        parentVersionId: row.parent_version_id,
        createdAt: Number(row.created_at),
        summary: row.summary,
      })),
    };
  }

  /** A version of a Route of the person, deleted or not, or `null` when there is none. */
  async version(
    on: Queryable,
    personId: string,
    routeId: string,
    versionId: string,
  ): Promise<RouteVersion | null> {
    const found = await on.query<{ version: RouteVersion }>(sql`
      select version
        from planning.route_version
       where person_id = ${personId} and route_id = ${routeId} and version_id = ${versionId}`);
    return found.rows[0]?.version ?? null;
  }

  /**
   * The address of the Route Page of a Route of the person that is not
   * deleted, or `null` when the person has no such Route.
   */
  async pageOf(on: Queryable, personId: string, routeId: string): Promise<string | null> {
    const found = await on.query<{ page_id: string }>(sql`
      select page_id
        from planning.route
       where person_id = ${personId} and route_id = ${routeId} and deleted_at is null`);
    return found.rows[0]?.page_id ?? null;
  }

  /** The Route of a Route Page, deleted or not, or `null` when no Route has that page. */
  async routeOfPage(on: Queryable, pageId: string): Promise<PagedRoute | null> {
    const found = await on.query<{
      person_id: string;
      route_id: string;
      name: string | null;
      deleted_at: string | null;
    }>(sql`
      select person_id, route_id, name, deleted_at
        from planning.route
       where page_id = ${pageId}`);
    const [row] = found.rows;
    if (row === undefined) return null;
    return {
      pageId,
      personId: row.person_id,
      routeId: row.route_id,
      name: row.name,
      deletedAt: row.deleted_at === null ? null : Number(row.deleted_at),
    };
  }

  /** Where each version of a Route of the person stands among the others. */
  async lineages(on: Queryable, personId: string, routeId: string): Promise<RouteVersionLineage[]> {
    const found = await on.query<{
      version_id: string;
      parent_version_id: string | null;
      created_at: string;
    }>(sql`
      select version_id, parent_version_id, created_at
        from planning.route_version
       where person_id = ${personId} and route_id = ${routeId}`);
    return found.rows.map((row) => ({
      versionId: row.version_id,
      parentVersionId: row.parent_version_id,
      createdAt: Number(row.created_at),
    }));
  }
}

import {
  currentRouteVersion,
  type PlanningVersions,
  type RouteRequest,
  type RouteVersion,
  type RouteVersionCreatedV1,
  type RouteVersionLineage,
  type RouteVersionSummary,
  type SavedRoute,
} from '@promenade/contracts';

import type { StoredOfferedRoute } from '../../planning.api.ts';

/** An option of a stored Route request: what a saved version is built from. */
export interface OfferedOption {
  readonly requestId: string;
  readonly request: RouteRequest;
  readonly versions: PlanningVersions;
  readonly offered: StoredOfferedRoute;
}

/**
 * The version an entry "Route version created" makes of the option it names
 * (`routeVersionCreatedV1Schema`): the Route as the planner returned it and
 * the verifier accepted it, with its walking lines, its request parameters,
 * the data versions it was planned on and the Places it names — the same the
 * device built from the answer it was offered. The planner made it, so it
 * breaks nothing.
 *
 * `places` and `breaks` are those the option was stored with, or, for one
 * stored before they were kept, what the caller found for it. `travel` —
 * what the edits of the version are computed with — is the option's.
 */
export function versionOfOption(
  created: RouteVersionCreatedV1,
  option: OfferedOption,
  found: Pick<RouteVersion, 'places' | 'breaks'> = { places: [], breaks: [] },
): RouteVersion {
  const { offered } = option;
  return {
    routeId: created.routeId,
    versionId: created.versionId,
    parentVersionId: created.parentVersionId,
    createdAt: created.createdAt,
    requestId: option.requestId,
    request: option.request,
    versions: option.versions,
    checkedAt: offered.checkedAt,
    route: offered.route,
    legLines: [...offered.legLines],
    violations: [],
    places: [...(offered.places ?? found.places)],
    breaks: [...(offered.breaks ?? found.breaks)],
    // A Route offered before it carried what its edits are computed with has none;
    // the server fills it in on the first edit (S1.2-02).
    ...(offered.travel === null ? {} : { travel: offered.travel }),
  };
}

/** What the collection shows of a version without opening it (`routeVersionSummarySchema`). */
export function summaryOf(version: RouteVersion): RouteVersionSummary {
  const { route } = version;
  return {
    versionId: version.versionId,
    parentVersionId: version.parentVersionId,
    createdAt: version.createdAt,
    cityId: version.request.cityId,
    travelMode: route.travelMode,
    character: route.character,
    startAt: route.startAt,
    finishAt: route.finishAt,
    placeCount: route.stops.filter((stop) => stop.type === 'place').length,
    origin: route.origin,
    violationCount: version.violations.length,
  };
}

/** A Route of the collection as it is stored: its name and when it was saved. */
export interface CollectedRoute {
  readonly routeId: string;
  readonly name: string | null;
  readonly savedAt: number;
}

/** A version as the collection reads it: where it stands among the versions, and its summary. */
export interface CollectedVersion extends RouteVersionLineage {
  readonly routeId: string;
  readonly summary: RouteVersionSummary;
}

/**
 * The Routes of a collection, each with its current version
 * ({@link currentRouteVersion}: of the versions no other names as its parent,
 * the one made last), the one saved last first; of two saved in the same
 * second, the one whose identifier sorts last. A Route with no version is
 * left out: none is saved without one.
 */
export function collectionOf(
  routes: readonly CollectedRoute[],
  versions: readonly CollectedVersion[],
): SavedRoute[] {
  const byRoute = new Map<string, CollectedVersion[]>();
  for (const version of versions) {
    const ofRoute = byRoute.get(version.routeId);
    if (ofRoute === undefined) byRoute.set(version.routeId, [version]);
    else ofRoute.push(version);
  }

  return routes
    .flatMap((route) => {
      const current = currentRouteVersion(byRoute.get(route.routeId) ?? []);
      if (current === null) return [];
      return [
        {
          routeId: route.routeId,
          name: route.name,
          savedAt: route.savedAt,
          currentVersion: current.summary,
        },
      ];
    })
    .sort((a, b) => b.savedAt - a.savedAt || compareDescending(a.routeId, b.routeId));
}

function compareDescending(a: string, b: string): number {
  if (a < b) return 1;
  return a > b ? -1 : 0;
}

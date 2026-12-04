import type { RouteRun, RouteRunList } from '@promenade/contracts';

import type { RouteRunFile } from './run-file.ts';

/**
 * Named runs of Route requests (S1.1-10): the requests of a file of data,
 * sent through the planning module one after another by a job of the server
 * and kept in the base with their answers and timings — so that a service
 * page draws them on the map of the city, and two runs of the same file show
 * what a change of configuration did to the same requests.
 *
 * A request of a run is answered exactly as a person's (`NFR-2`), stored the
 * same way, and counted against no limit (`PlanningApi.requestRoutesForJob`).
 */
export const ROUTE_RUNS_API = Symbol('RouteRunsApi');

export interface RouteRunsApi {
  /**
   * Sends the requests of `data/route-runs/<name>.json` and keeps them as a
   * run of that name. Rejects with a `RouteRunFileError` when the file is
   * missing or wrong, and with a `RouteRunCityError` when its city has no
   * published version; nothing is stored then.
   */
  recordFile(name: string): Promise<RouteRun>;

  /** The same for requests that are not in a file of the image: a test's, built from its town. */
  record(name: string, file: RouteRunFile): Promise<RouteRun>;

  /** The runs, the latest first. */
  runs(): Promise<RouteRunList>;

  /**
   * A run with each request, its answer, its timings and the measures of its
   * options (S1.1-11), or `null` when there is none.
   */
  run(runId: string): Promise<RouteRun | null>;
}

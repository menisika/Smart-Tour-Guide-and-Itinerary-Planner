import {
  routeRunEndpoint,
  routeRunsEndpoint,
  type CityList,
  type CityMapAddress,
  type RouteRun,
  type RouteRunList,
} from '@promenade/contracts';

import { askEndpoint, type ApiAnswer } from '../../api/endpoint';
import { planningApi } from '../../api/planning';

/**
 * What the service page of the stored runs asks the API (S1.1-10): the runs,
 * one run with its requests and answers, and the cities with their names, time
 * zones and maps. The endpoints of runs answer in the local environment only;
 * elsewhere they answer `request.not-found`.
 *
 * The page takes this interface, so that a test hands it answers without a server.
 */
export interface RunsApi {
  runs(signal?: AbortSignal): Promise<ApiAnswer<RouteRunList>>;
  run(runId: string, signal?: AbortSignal): Promise<ApiAnswer<RouteRun>>;
  cities(signal?: AbortSignal): Promise<ApiAnswer<CityList>>;
  cityMap(cityId: string, signal?: AbortSignal): Promise<ApiAnswer<CityMapAddress>>;
}

const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

/** The API of the server this build talks to. */
export const runsApi: RunsApi = {
  runs: (signal) => askEndpoint(routeRunsEndpoint, withSignal(signal)),
  run: (runId, signal) =>
    askEndpoint(routeRunEndpoint, { params: { runId }, ...withSignal(signal) }),
  cities: (signal) => planningApi.cities(signal),
  cityMap: (cityId, signal) => planningApi.cityMap(cityId, signal),
};

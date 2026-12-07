import {
  citiesEndpoint,
  cityMapEndpoint,
  type GeoPoint,
  type NearbyPlaces,
  placesNearEndpoint,
  routeRequestEndpoint,
  type CityList,
  type CityMapAddress,
  type RouteRequest,
  type RouteResponse,
} from '@promenade/contracts';

import { askEndpoint, type ApiAnswer } from './endpoint';

/**
 * What the request screen asks the API, in the types of `contracts`
 * (ADR-0025, point 2). A screen takes this interface, so that a test hands
 * it answers without a server.
 *
 * Nothing here throws: an answer is `ok`, `refused` with a stable code — for
 * `request.too-many` also when to try again — or `unreachable`.
 */
export interface PlanningApi {
  /** The cities of the base with their areas; one with a published version can be asked for. */
  cities(signal?: AbortSignal): Promise<ApiAnswer<CityList>>;
  /** Where the base map of a published city is, with its attribution. */
  cityMap(cityId: string, signal?: AbortSignal): Promise<ApiAnswer<CityMapAddress>>;
  /**
   * Routes for a request (`RTE-1`): the first options for option number 0,
   * one further option for another number (`RTE-8`), or the statement that
   * nothing fits. The start and the finish travel in the body, never in the
   * address.
   */
  routes(request: RouteRequest, signal?: AbortSignal): Promise<ApiAnswer<RouteResponse>>;
  /**
   * The Places of the published version of a city near a point, nearest
   * first, with the version they are of (`EDT-2`: a Place chosen on the map).
   * The point travels in the body, never in the address.
   */
  placesNear(
    cityId: string,
    near: { readonly point: GeoPoint; readonly radiusMeters: number; readonly limit: number },
    signal?: AbortSignal,
  ): Promise<ApiAnswer<NearbyPlaces>>;
}

const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

/** The planning API of the server this build talks to. */
export const planningApi: PlanningApi = {
  cities: (signal) => askEndpoint(citiesEndpoint, withSignal(signal)),
  cityMap: (cityId, signal) =>
    askEndpoint(cityMapEndpoint, { params: { cityId }, ...withSignal(signal) }),
  routes: (request, signal) =>
    askEndpoint(routeRequestEndpoint, { body: request, ...withSignal(signal) }),
  placesNear: (cityId, near, signal) =>
    askEndpoint(placesNearEndpoint, {
      params: { cityId },
      body: { point: near.point, radiusMeters: near.radiusMeters, limit: near.limit },
      ...withSignal(signal),
    }),
};

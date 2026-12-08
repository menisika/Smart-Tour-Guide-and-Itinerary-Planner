import {
  routePageAddressEndpoint,
  routePageEndpoint,
  type RoutePageAddress,
  type SharedRoute,
} from '@promenade/contracts';

import { askEndpoint, type ApiAnswer } from './endpoint';

/**
 * What the Route screen and the Route Page ask the API of Route Pages
 * (`EDT-7`), in the types of `contracts`. A screen takes this interface, so
 * that a test hands it answers without a server. Nothing here throws.
 */
export interface RoutePagesApi {
  /**
   * The Route Page of a Route of the person's collection: `refused` with
   * `planning.route-unknown` while the server does not hold the Route yet —
   * a Route saved on a device and not yet delivered has no link to share.
   */
  address(routeId: string, signal?: AbortSignal): Promise<ApiAnswer<RoutePageAddress>>;
  /** The Route a page shows, read without a token. */
  page(pageId: string, signal?: AbortSignal): Promise<ApiAnswer<SharedRoute>>;
}

const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

/** The Route Pages of the server this build talks to. */
export const routePagesApi: RoutePagesApi = {
  address: (routeId, signal) =>
    askEndpoint(routePageAddressEndpoint, { params: { routeId }, ...withSignal(signal) }),
  page: (pageId, signal) =>
    askEndpoint(routePageEndpoint, { params: { pageId }, ...withSignal(signal) }),
};

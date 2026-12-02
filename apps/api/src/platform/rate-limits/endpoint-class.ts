import type { Endpoint } from '@promenade/contracts';

/**
 * The classes of endpoint the in-process limiter knows (ADR-0028, point 2).
 * Each has a limit of its own, and a caller has a bucket in each. A class is
 * added here, with its limit in the configuration, when some endpoints need a
 * rate apart from the rest.
 */
export const endpointClasses = ['cheap'] as const;
export type EndpointClass = (typeof endpointClasses)[number];

/**
 * The class of an endpoint, or `null` for one that is not limited.
 *
 * - Every endpoint under `/api` is `cheap` — also the costly ones, which are
 *   counted in the database on top of it (`CostlyRequests`).
 * - Whatever lies outside `/api` is not limited: today the two health checks,
 *   which the platform's probes call and which must answer whatever the
 *   callers of the API do.
 * - A route bound to no endpoint is refused by the contract interceptor; until
 *   then it is limited like the rest.
 */
export function endpointClassOf(
  endpoint: Pick<Endpoint, 'path'> | undefined,
): EndpointClass | null {
  if (endpoint === undefined) return 'cheap';
  return endpoint.path.startsWith('/api/') ? 'cheap' : null;
}

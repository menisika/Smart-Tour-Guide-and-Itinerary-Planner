/**
 * The limits of requests (ADR-0028): what the rest of the API uses of them.
 *
 * A module counts a costly request through `CostlyRequests`, injected by
 * `COSTLY_REQUESTS`; the application imports `RateLimitsModule` and registers
 * `RateLimitGuard` for every route.
 */
export {
  COSTLY_REQUESTS,
  type CostlyRequestClass,
  costlyRequestClasses,
  type CostlyRequests,
} from './costly-requests.ts';
export { type Clock, RATE_LIMIT_CLOCK } from './clock.ts';
export { type EndpointClass, endpointClasses } from './endpoint-class.ts';
export { type LimitKey } from './limit-key.ts';
export { RateLimitGuard } from './rate-limit.guard.ts';
export { RateLimitedRoutesModule } from './rate-limited-routes.module.ts';
export { RateLimitsModule } from './rate-limits.module.ts';
export { type RefusalCount, RateLimitRefusals } from './refusals.ts';
export { type LimitId, limitIds, LIMITS_CACHE_SECONDS, RequestLimits } from './request-limits.ts';

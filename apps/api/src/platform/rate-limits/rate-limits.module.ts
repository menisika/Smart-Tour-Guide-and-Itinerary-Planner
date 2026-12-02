import { Global, Module } from '@nestjs/common';

import { RATE_LIMIT_CLOCK, systemClock } from './clock.ts';
import { COSTLY_REQUESTS } from './costly-requests.ts';
import { DatabaseCostlyRequests } from './database-costly-requests.ts';
import { RateLimitGuard } from './rate-limit.guard.ts';
import { RateLimitRefusals } from './refusals.ts';
import { RequestLimits } from './request-limits.ts';
import { TokenBuckets } from './token-buckets.ts';

/**
 * The limits of requests, for the whole application (ADR-0028):
 *
 * - `COSTLY_REQUESTS` — the count of costly requests, which a module calls in
 *   the unit of work that does the work;
 * - `RateLimitGuard` — the limiter of the cheap endpoints. The application
 *   registers it for every route, after the authentication guard:
 *   `{ provide: APP_GUARD, useExisting: RateLimitGuard }`;
 * - `RateLimitRefusals` — how many requests were refused, for whoever reports
 *   metrics.
 *
 * The buckets and the count of refusals live in the process, one of each. It
 * needs the configuration and the database, both global.
 */
@Global()
@Module({
  providers: [
    { provide: RATE_LIMIT_CLOCK, useValue: systemClock },
    { provide: TokenBuckets, useFactory: () => new TokenBuckets() },
    RequestLimits,
    RateLimitRefusals,
    RateLimitGuard,
    { provide: COSTLY_REQUESTS, useClass: DatabaseCostlyRequests },
  ],
  exports: [COSTLY_REQUESTS, RateLimitGuard, RateLimitRefusals, RequestLimits],
})
export class RateLimitsModule {}

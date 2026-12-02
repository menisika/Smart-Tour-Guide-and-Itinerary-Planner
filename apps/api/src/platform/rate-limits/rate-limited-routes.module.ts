import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { RateLimitGuard } from './rate-limit.guard.ts';
import { RateLimitsModule } from './rate-limits.module.ts';

/**
 * Puts the limiter of requests on every route of the API (ADR-0028, point 2).
 *
 * Importing the module is the registration, as with `AuthenticationModule`.
 * **Import it after `AuthenticationModule`:** guards of the application run
 * in the order their modules are imported, and the limiter keys on the person
 * the authentication guard found. A guard listed among the providers of the
 * root module itself would run before both.
 */
@Module({
  imports: [RateLimitsModule],
  providers: [{ provide: APP_GUARD, useExisting: RateLimitGuard }],
})
export class RateLimitedRoutesModule {}

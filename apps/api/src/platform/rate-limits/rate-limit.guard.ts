import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { endpointOf } from '../http/contract.interceptor.ts';
import { callerOf } from '../http/index.ts';
import { type Clock, RATE_LIMIT_CLOCK } from './clock.ts';
import { endpointClassOf } from './endpoint-class.ts';
import { limitKeyOf } from './limit-key.ts';
import { RateLimitRefusals } from './refusals.ts';
import { RequestLimits } from './request-limits.ts';
import { TokenBuckets } from './token-buckets.ts';

/**
 * Limits the cheap endpoints in the process (ADR-0028, point 2): a token
 * bucket per caller and class of endpoint. Over the limit the answer is
 * `request.too-many` with when to try again.
 *
 * It is registered after the authentication guard, so that a request with a
 * verified token is limited by its person and only a request without one by
 * the coarse prefix of its network address (point 1).
 *
 * An endpoint outside the classes — the health checks — passes untouched:
 * nothing is counted for it and the database is not asked for the limits.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limits: RequestLimits,
    private readonly buckets: TokenBuckets,
    private readonly refusals: RateLimitRefusals,
    @Inject(RATE_LIMIT_CLOCK) private readonly clock: Clock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const endpointClass = endpointClassOf(endpointOf(this.reflector, context));
    if (endpointClass === null) return true;

    const key = limitKeyOf(callerOf(context.switchToHttp().getRequest<Request>()));
    const limit = await this.limits.limitOf(endpointClass);
    const taken = this.buckets.take(
      `${endpointClass} ${key.kind} ${key.value}`,
      limit,
      this.clock(),
    );
    if (!taken.allowed) {
      throw this.refusals.refuse(endpointClass, key.kind, limit, taken.retryAfterSeconds);
    }
    return true;
  }
}

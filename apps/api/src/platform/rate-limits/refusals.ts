import { Injectable, Logger } from '@nestjs/common';

import type { RequestLimit } from '../config/app-config.ts';
import { ApiError } from '../http/index.ts';
import type { LimitKey } from './limit-key.ts';
import type { LimitId } from './request-limits.ts';

/** How many requests of one class, keyed one way, were refused since the process started. */
export interface RefusalCount {
  readonly limitId: LimitId;
  readonly keyKind: LimitKey['kind'];
  readonly refusals: number;
}

/**
 * The one answer over a limit, and its record (ADR-0028; S1.1-07).
 *
 * Both the limiter of the cheap endpoints and the counter of the costly ones
 * refuse through here, so a refusal is always the same `request.too-many`
 * with its retry-after hint, and is always recorded the same way:
 *
 * - a count in the process, by class and by kind of key, which
 *   {@link snapshot} gives — the metric of refusals until the API has a
 *   metrics facility to hand it to;
 * - one log line, `rate-limit.refused class=… key=… retry-after=…`, which
 *   names the class and the kind of key and never the key itself: neither a
 *   person's identifier nor any part of a network address is logged.
 */
@Injectable()
export class RateLimitRefusals {
  private readonly logger = new Logger('RateLimits');
  private readonly counts = new Map<string, RefusalCount>();

  /** Records a refusal and gives the error to throw. */
  refuse(
    limitId: LimitId,
    keyKind: LimitKey['kind'],
    limit: RequestLimit,
    retryAfterSeconds: number,
  ): ApiError {
    const retryAfter = Math.max(1, Math.ceil(retryAfterSeconds));
    const counted = `${limitId} ${keyKind}`;
    const refusals = (this.counts.get(counted)?.refusals ?? 0) + 1;
    this.counts.set(counted, { limitId, keyKind, refusals });
    this.logger.warn(
      `rate-limit.refused class=${limitId} key=${keyKind} retry-after=${retryAfter}`,
    );

    return new ApiError(
      'request.too-many',
      `Too many requests of the class "${limitId}": at most ${limit.maxRequests} in ${limit.windowSeconds} s. Try again in ${retryAfter} s.`,
      { retryAfterSeconds: retryAfter },
    );
  }

  /** The refusals since the process started, in the order their classes were first refused. */
  snapshot(): readonly RefusalCount[] {
    return [...this.counts.values()];
  }
}

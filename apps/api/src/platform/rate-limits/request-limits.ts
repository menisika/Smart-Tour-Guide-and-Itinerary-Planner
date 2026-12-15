import { Inject, Injectable, Logger } from '@nestjs/common';

import { APP_CONFIG, type AppConfig, type RequestLimit } from '../config/app-config.ts';
import { Database, sql } from '../database/index.ts';
import { type Clock, RATE_LIMIT_CLOCK } from './clock.ts';
import { type CostlyRequestClass, costlyRequestClasses } from './costly-requests.ts';
import { type EndpointClass, endpointClasses } from './endpoint-class.ts';

/**
 * Everything that has a limit: the classes of endpoint limited in the process
 * and the classes of costly request counted in the database. The name is the
 * `limit_id` of `platform.rate_limit` and of `platform.costly_request_count`.
 */
export const limitIds = [...endpointClasses, ...costlyRequestClasses] as const;
export type LimitId = EndpointClass | CostlyRequestClass;

/** The part of the configuration of the API the limits read. */
export type RateLimitSettings = Pick<AppConfig, 'rateLimits'>;

/**
 * The limit of each class in the configuration the API started with. A class
 * added to either list above does not compile until it has its limit here.
 */
export function configuredLimits(
  config: RateLimitSettings,
): Readonly<Record<LimitId, RequestLimit>> {
  return {
    cheap: config.rateLimits.cheap,
    'route-request': config.rateLimits.routeRequest,
    'invitation-answer': config.rateLimits.invitationAnswer,
  };
}

/** For how long the limits read from the database are used before they are read again. */
export const LIMITS_CACHE_SECONDS = 30;

interface LimitRow {
  limit_id: string;
  max_requests: number;
  window_seconds: number;
}

/**
 * The limits in force, for the limiter of the cheap endpoints: those of the
 * configuration, each replaced by the row of `platform.rate_limit` an
 * Administrator wrote for its class (ADR-0028; S1.1-07).
 *
 * The table is read on a request, at most once in `LIMITS_CACHE_SECONDS`, so
 * a changed row takes effect within that time and without a restart, and a
 * request does not pay a query each time. Nothing is read on a timer
 * (ADR-0024, rule 1).
 *
 * When the database cannot be reached the last limits read stay in force —
 * those of the configuration if none was ever read — and the next attempt
 * waits for the same time, so the limiter outlives the database.
 *
 * The counter of costly requests does not use this cache: it reads the row of
 * its class in the statement that counts.
 */
@Injectable()
export class RequestLimits {
  private readonly logger = new Logger('RateLimits');
  private readonly configured: Readonly<Record<LimitId, RequestLimit>>;
  private changed: ReadonlyMap<string, RequestLimit> = new Map();
  /** When the table was last read or last failed to be read. */
  private readAtMs: number | null = null;
  private reading = false;

  constructor(
    @Inject(APP_CONFIG) config: RateLimitSettings,
    private readonly database: Database,
    @Inject(RATE_LIMIT_CLOCK) private readonly clock: Clock,
  ) {
    this.configured = configuredLimits(config);
  }

  /** The limit of a class in force now. */
  async limitOf(limitId: LimitId): Promise<RequestLimit> {
    await this.readWhenStale();
    return this.changed.get(limitId) ?? this.configured[limitId];
  }

  private async readWhenStale(): Promise<void> {
    const nowMs = this.clock();
    const fresh = this.readAtMs !== null && nowMs - this.readAtMs < LIMITS_CACHE_SECONDS * 1000;
    // While one request reads, the others go on with what is known.
    if (fresh || this.reading) return;

    this.reading = true;
    try {
      const { rows } = await this.database.query<LimitRow>(
        sql`select limit_id, max_requests, window_seconds from platform.rate_limit`,
      );
      this.changed = new Map(
        rows
          .filter((row) => isLimit(row.max_requests) && isLimit(row.window_seconds))
          .map((row) => [
            row.limit_id,
            { maxRequests: row.max_requests, windowSeconds: row.window_seconds },
          ]),
      );
    } catch (error) {
      this.logger.warn(
        `The limits of requests could not be read from the database; the last known ones stay in force: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.readAtMs = nowMs;
      this.reading = false;
    }
  }
}

/** The table's own constraints say the same; a row that breaks them is not a limit. */
function isLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

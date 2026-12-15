import type { AddressInfo } from 'node:net';

import { Global, type LoggerService, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  CLIENT_VERSION_HEADER,
  compatibilityEndpoint,
  endpoints,
  errorEnvelopeSchema,
  healthEndpoint,
  livenessEndpoint,
} from '@promenade/contracts';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';

import { CompatibilityModule } from '../compatibility/compatibility.module.ts';
import { APP_CONFIG, type AppConfig } from '../config/app-config.ts';
import { Database } from '../database/index.ts';
import { DATABASE_POOL } from '../database/pool.ts';
import { HealthModule } from '../health/health.module.ts';
import { HttpBoundaryModule } from '../http/http.module.ts';
import { endpointClassOf } from './endpoint-class.ts';
import {
  LIMITS_CACHE_SECONDS,
  RATE_LIMIT_CLOCK,
  RateLimitGuard,
  RateLimitRefusals,
  RateLimitsModule,
} from './index.ts';

/**
 * The limiter of the cheap endpoints on a running API (ADR-0028, point 2):
 * the real guard, the real error filter and two real controllers — one under
 * `/api`, and the health checks — with a clock the test moves and a database
 * the test plays.
 */

const CLIENT = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };

interface LimitRow {
  limit_id: string;
  max_requests: number;
  window_seconds: number;
}

/** Stands in for the database: answers the query of the limits, and counts every statement. */
class FakeDatabase {
  rows: LimitRow[] = [];
  failure: Error | null = null;
  readonly statements: string[] = [];

  readonly pool = {
    query: (text: string) => {
      this.statements.push(text);
      if (this.failure !== null) return Promise.reject(this.failure);
      if (text.includes('platform.rate_limit')) {
        return Promise.resolve({ rows: this.rows, rowCount: this.rows.length });
      }
      // The health check.
      return Promise.resolve({
        rows: [{ postgres_version: '18.1', postgis_version: '3.6.1' }],
        rowCount: 1,
      });
    },
    end: () => Promise.resolve(),
  };

  get limitQueries(): number {
    return this.statements.filter((text) => text.includes('platform.rate_limit')).length;
  }
}

interface Running {
  readonly app: NestExpressApplication;
  readonly baseUrl: string;
  readonly database: FakeDatabase;
  readonly logged: string[];
  /** Moves the clock forward. */
  readonly advance: (seconds: number) => void;
}

const running: NestExpressApplication[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map((app) => app.close()));
});

async function start(cheap: { maxRequests: number; windowSeconds: number }): Promise<Running> {
  const config = {
    minimumClientVersion: { mobile: '0.0.0', web: '0.0.0', console: '0.0.0' },
    rateLimits: {
      cheap,
      routeRequest: { maxRequests: 5, windowSeconds: 3600 },
      invitationAnswer: { maxRequests: 5, windowSeconds: 3600 },
    },
    validateResponses: true,
  } as unknown as AppConfig;
  const database = new FakeDatabase();
  let nowMs = 1_000_000_000_000;

  @Global()
  @Module({
    providers: [
      { provide: APP_CONFIG, useValue: config },
      { provide: DATABASE_POOL, useValue: database.pool },
      { provide: Database, useFactory: () => new Database(database.pool as unknown as Pool) },
    ],
    exports: [APP_CONFIG, DATABASE_POOL, Database],
  })
  class SurroundingsModule {}

  const moduleRef = await Test.createTestingModule({
    imports: [
      SurroundingsModule,
      HttpBoundaryModule,
      RateLimitsModule,
      CompatibilityModule,
      HealthModule,
    ],
    // As the application registers it: one guard, shared with nothing else.
    providers: [{ provide: APP_GUARD, useExisting: RateLimitGuard }],
  })
    .overrideProvider(RATE_LIMIT_CLOCK)
    .useValue(() => nowMs)
    .compile();

  const logged: string[] = [];
  const keep = (message: unknown) => {
    logged.push(String(message));
  };
  const logger: LoggerService = { log: keep, warn: keep, error: keep, debug: keep, verbose: keep };

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(logger);
  await app.listen(0, '127.0.0.1');
  running.push(app);

  const { port } = app.getHttpServer().address() as AddressInfo;
  return {
    app,
    baseUrl: `http://127.0.0.1:${port}`,
    database,
    logged,
    advance: (seconds) => {
      nowMs += seconds * 1000;
    },
  };
}

const cheapCall = (api: Running) =>
  fetch(`${api.baseUrl}${compatibilityEndpoint.path}`, { headers: CLIENT });

async function statuses(api: Running, times: number): Promise<number[]> {
  const answers: number[] = [];
  for (let index = 0; index < times; index += 1) answers.push((await cheapCall(api)).status);
  return answers;
}

describe('which endpoints the in-process limiter covers', () => {
  it('every endpoint of contracts under /api is cheap, and the health checks are not limited', () => {
    for (const endpoint of endpoints) {
      const expected = endpoint.path.startsWith('/api/') ? 'cheap' : null;
      expect(endpointClassOf(endpoint), endpoint.path).toBe(expected);
    }

    expect(endpointClassOf(healthEndpoint)).toBeNull();
    expect(endpointClassOf(livenessEndpoint)).toBeNull();
    expect(endpointClassOf(compatibilityEndpoint)).toBe('cheap');
  });

  it('a route bound to no endpoint is limited as a cheap one', () => {
    expect(endpointClassOf(undefined)).toBe('cheap');
  });
});

describe('a cheap endpoint', () => {
  it('refuses above its rate and recovers after the window', async () => {
    const api = await start({ maxRequests: 3, windowSeconds: 60 });

    expect(await statuses(api, 4)).toEqual([200, 200, 200, 429]);

    api.advance(60);

    expect(await statuses(api, 4)).toEqual([200, 200, 200, 429]);
  });

  it('answers over the limit with the stable code and when to try again', async () => {
    const api = await start({ maxRequests: 3, windowSeconds: 60 });
    await statuses(api, 3);
    api.advance(5);

    const refused = await cheapCall(api);

    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('15');
    const envelope = errorEnvelopeSchema.parse(await refused.json());
    expect(envelope.error.code).toBe('request.too-many');
    expect(envelope.error.retryAfterSeconds).toBe(15);
  });

  it('lets one request through as soon as one token is back', async () => {
    const api = await start({ maxRequests: 3, windowSeconds: 60 });
    await statuses(api, 4);

    api.advance(20);

    expect(await statuses(api, 2)).toEqual([200, 429]);
  });

  it('records each refusal: a count by class and kind of key, and one log line without the address', async () => {
    const api = await start({ maxRequests: 1, windowSeconds: 60 });
    await statuses(api, 3);

    expect(api.app.get(RateLimitRefusals).snapshot()).toEqual([
      { limitId: 'cheap', keyKind: 'network', refusals: 2 },
    ]);
    const lines = api.logged.filter((line) => line.includes('rate-limit.refused'));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/class=cheap key=network retry-after=\d+/);
    expect(api.logged.join('\n')).not.toContain('127.0.0.1');
  });
});

describe('the health checks', () => {
  it('are never refused, and the limiter does not query the database for them', async () => {
    const api = await start({ maxRequests: 1, windowSeconds: 60 });

    for (let index = 0; index < 5; index += 1) {
      expect((await fetch(`${api.baseUrl}${livenessEndpoint.path}`)).status).toBe(200);
    }
    expect(api.database.statements).toEqual([]);

    for (let index = 0; index < 5; index += 1) {
      expect((await fetch(`${api.baseUrl}${healthEndpoint.path}`)).status).toBe(200);
    }
    expect(api.database.limitQueries).toBe(0);
  });
});

describe('the limit an Administrator changed (platform.rate_limit)', () => {
  it('takes precedence over the configuration', async () => {
    const api = await start({ maxRequests: 100, windowSeconds: 60 });
    api.database.rows = [{ limit_id: 'cheap', max_requests: 2, window_seconds: 60 }];

    expect(await statuses(api, 3)).toEqual([200, 200, 429]);
  });

  it('takes effect without a restart, once the short cache has run out', async () => {
    const api = await start({ maxRequests: 2, windowSeconds: 60 });
    expect(await statuses(api, 3)).toEqual([200, 200, 429]);

    api.database.rows = [{ limit_id: 'cheap', max_requests: 5, window_seconds: 60 }];
    api.advance(LIMITS_CACHE_SECONDS);

    expect(await statuses(api, 6)).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('returns to the configuration when the row is removed', async () => {
    const api = await start({ maxRequests: 2, windowSeconds: 60 });
    api.database.rows = [{ limit_id: 'cheap', max_requests: 1, window_seconds: 60 }];
    expect(await statuses(api, 2)).toEqual([200, 429]);

    api.database.rows = [];
    api.advance(60);

    expect(await statuses(api, 3)).toEqual([200, 200, 429]);
  });

  it('is read once for many requests, not on each', async () => {
    const api = await start({ maxRequests: 100, windowSeconds: 60 });

    await statuses(api, 20);
    expect(api.database.limitQueries).toBe(1);

    api.advance(LIMITS_CACHE_SECONDS);
    await statuses(api, 20);
    expect(api.database.limitQueries).toBe(2);
  });

  it('ignores a row whose numbers are not a limit', async () => {
    const api = await start({ maxRequests: 2, windowSeconds: 60 });
    api.database.rows = [{ limit_id: 'cheap', max_requests: 0, window_seconds: 60 }];

    expect(await statuses(api, 3)).toEqual([200, 200, 429]);
  });
});

describe('when the database cannot be reached', () => {
  it('the limiter keeps working with the limits of the configuration', async () => {
    const api = await start({ maxRequests: 2, windowSeconds: 60 });
    api.database.failure = new Error('connect ECONNREFUSED');

    expect(await statuses(api, 3)).toEqual([200, 200, 429]);
  });

  it('asks again only after the cache time, not on every request', async () => {
    const api = await start({ maxRequests: 100, windowSeconds: 60 });
    api.database.failure = new Error('connect ECONNREFUSED');

    await statuses(api, 10);

    expect(api.database.limitQueries).toBe(1);
    expect(api.logged.filter((line) => line.includes('could not be read'))).toHaveLength(1);
  });

  it('keeps the last limits it read while the database is away', async () => {
    const api = await start({ maxRequests: 100, windowSeconds: 60 });
    api.database.rows = [{ limit_id: 'cheap', max_requests: 1, window_seconds: 60 }];
    expect(await statuses(api, 2)).toEqual([200, 429]);

    api.database.failure = new Error('connect ECONNREFUSED');
    api.advance(60);

    expect(await statuses(api, 2)).toEqual([200, 429]);
  });
});

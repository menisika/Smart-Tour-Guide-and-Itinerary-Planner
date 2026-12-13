import type { NestExpressApplication } from '@nestjs/platform-express';
import { healthReportSchema, livenessReportSchema } from '@promenade/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PLANNING_API } from './modules/planning/index.ts';
import { LANGUAGE_MODEL } from './ports/language-model/language-model.port.ts';
import { ReplayLanguageModel } from './ports/language-model/replay-language-model.adapter.ts';
import { OBJECT_STORE } from './ports/object-store/index.ts';
import { type FakePool, poolWithPostgis, startApi } from './testing/start-api.ts';

let app: NestExpressApplication | undefined;

async function startApiWith(pool: FakePool): Promise<string> {
  const running = await startApi({ pool });
  app = running.app;
  return running.baseUrl;
}

/** Stands in for a database that cannot be reached. */
function unreachablePool(): FakePool {
  return {
    query: () => Promise.reject(new Error('connect ECONNREFUSED')),
    end: () => Promise.resolve(),
  };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/**
 * Each test here starts the whole API: NestJS builds every module and the
 * routes of the boundary, CPU time that grows with the load. Measured on
 * 13 December 2026: about 0.2 s on a quiet machine, up to 1.5 s at a load
 * average of 33 to 44 on 14 cores, and past the default five seconds on a
 * busier one during a full run. The budget is about ten times the slowest
 * measured start; a hang still fails.
 */
vi.setConfig({ testTimeout: 15_000 });

describe('the API as a whole', () => {
  it('wires every module: the dependency graph resolves', async () => {
    await startApiWith(poolWithPostgis('3.6.1'));

    expect(app?.get(PLANNING_API, { strict: false })).toBeDefined();
    expect(app?.get(LANGUAGE_MODEL, { strict: false })).toBeInstanceOf(ReplayLanguageModel);
    expect(app?.get(OBJECT_STORE, { strict: false })).toBeDefined();
  });

  it('GET /health reports the database and the PostGIS version', async () => {
    const baseUrl = await startApiWith(poolWithPostgis('3.6.1'));

    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);
    expect(healthReportSchema.parse(await response.json())).toEqual({
      status: 'ok',
      database: { reachable: true, postgresVersion: '18.1', postgisVersion: '3.6.1' },
    });
  });

  it('GET /health answers 503 with the same report when the database is unreachable', async () => {
    const baseUrl = await startApiWith(unreachablePool());

    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(503);
    expect(healthReportSchema.parse(await response.json())).toEqual({
      status: 'unavailable',
      database: { reachable: false, postgresVersion: null, postgisVersion: null },
    });
  });

  it('GET /health/live answers without touching the database', async () => {
    const pool = unreachablePool();
    let queries = 0;
    const baseUrl = await startApiWith({
      ...pool,
      query: () => {
        queries += 1;
        return pool.query();
      },
    });

    const response = await fetch(`${baseUrl}/health/live`);

    expect(response.status).toBe(200);
    expect(livenessReportSchema.parse(await response.json())).toEqual({ status: 'ok' });
    expect(queries).toBe(0);
  });

  it('keeps the health checks outside the /api prefix', async () => {
    const baseUrl = await startApiWith(poolWithPostgis('3.6.1'));

    expect((await fetch(`${baseUrl}/api/health`)).status).toBe(404);
  });
});

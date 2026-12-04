import type { AddressInfo } from 'node:net';

import { Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  CLIENT_VERSION_HEADER,
  errorEnvelopeSchema,
  type RouteRun,
  routeRunEndpoint,
  routeRunListSchema,
  routeRunSchema,
  routeRunsEndpoint,
} from '@promenade/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { configureApi } from '../../../../configure-api.ts';
import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { ConfigModule } from '../../../../platform/config/config.module.ts';
import { DomainEventsModule } from '../../../../platform/events/index.ts';
import { HttpBoundaryModule } from '../../../../platform/http/http.module.ts';
import { registeredRoutes, testConfig } from '../../../../testing/start-api.ts';
import { routeRequest } from '../testing/requests.ts';
import { TOWN_ID, TUESDAY_MORNING } from '../testing/town.ts';
import { RouteRunsController } from './route-runs.controller.ts';
import { ROUTE_RUNS_API, type RouteRunsApi } from './route-runs.api.ts';

const CLIENT = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };
const RUN_ID = '4b0c5e2a-6f1d-4c3e-9a57-2d8e1f0b7c64';

/** A run of two requests, one refused: what the base gives back. */
const storedRun: RouteRun = {
  runId: RUN_ID,
  name: 'a-run',
  cityId: TOWN_ID,
  startedAt: TUESDAY_MORNING - 60,
  finishedAt: TUESDAY_MORNING - 55,
  requestCount: 2,
  entries: [
    {
      position: 0,
      label: 'nothing fits in five minutes',
      request: routeRequest({ durationSeconds: 300 }),
      response: {
        requestId: '0d7e6a9b-3c2f-4e81-b5a4-6f9c8d7e1a20',
        versions: {
          cityVersion: { cityId: TOWN_ID, versionId: 'town-1' },
          scoreVersions: ['fallback-1'],
          plannerConfigId: 'planner-1',
        },
        startAt: TUESDAY_MORNING,
        checkedAt: TUESDAY_MORNING - 58,
        answer: { outcome: 'infeasible', reason: 'budget-below-travel', relaxations: [] },
        places: [],
        breaks: [],
      },
      errorCode: null,
      timings: { prepareMillis: 4, planMillis: 11, totalMillis: 17 },
      measures: [],
    },
    {
      position: 1,
      label: 'a start far from the town',
      request: routeRequest({ start: { kind: 'point', latitude: 40, longitude: 40 } }),
      response: null,
      errorCode: 'planning.outside-any-city',
      timings: null,
      measures: [],
    },
  ],
};

/** The runs, as a double of the interface of the module that keeps them. */
class RunsDouble implements Pick<RouteRunsApi, 'runs' | 'run'> {
  reads = 0;

  runs() {
    this.reads += 1;
    const { entries: _entries, ...summary } = storedRun;
    return Promise.resolve({ runs: [summary] });
  }

  run(runId: string) {
    this.reads += 1;
    return Promise.resolve(runId === RUN_ID ? storedRun : null);
  }
}

let app: NestExpressApplication | null = null;

afterEach(async () => {
  await app?.close();
  app = null;
});

async function start(
  config: Partial<AppConfig>,
): Promise<{ readonly baseUrl: string; readonly runs: RunsDouble }> {
  const runs = new RunsDouble();

  @Module({
    controllers: [RouteRunsController],
    providers: [{ provide: ROUTE_RUNS_API, useValue: runs }],
  })
  class RunsOnly {}

  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule, DomainEventsModule, HttpBoundaryModule, RunsOnly],
  })
    .overrideProvider(APP_CONFIG)
    .useValue({ ...testConfig, ...config })
    .compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  configureApi(app, { ...testConfig, ...config });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, runs };
}

const get = (baseUrl: string, path: string) => fetch(`${baseUrl}${path}`, { headers: CLIENT });

async function code(response: Response): Promise<string> {
  return errorEnvelopeSchema.parse(await response.json()).error.code;
}

describe('the stored runs of Route requests', () => {
  it('are bound to their endpoints of contracts', async () => {
    await start({ serviceEndpoints: true });

    expect(app === null ? [] : registeredRoutes(app)).toEqual(
      expect.arrayContaining([
        `${routeRunsEndpoint.method} ${routeRunsEndpoint.path}`,
        `${routeRunEndpoint.method} ${routeRunEndpoint.path}`,
      ]),
    );
  });

  it('are listed, the latest first, in the local environment', async () => {
    const { baseUrl } = await start({ serviceEndpoints: true });

    const response = await get(baseUrl, routeRunsEndpoint.path);

    expect(response.status).toBe(200);
    expect(routeRunListSchema.parse(await response.json()).runs).toEqual([
      expect.objectContaining({ runId: RUN_ID, name: 'a-run', requestCount: 2 }),
    ]);
  });

  it('give one run with its requests, answers and timings, as the base keeps it', async () => {
    const { baseUrl } = await start({ serviceEndpoints: true });

    const response = await get(baseUrl, `/api/service/route-runs/${RUN_ID}`);

    expect(response.status).toBe(200);
    expect(routeRunSchema.parse(await response.json())).toEqual(storedRun);
  });

  it('answer an identifier that names no run with planning.run-unknown', async () => {
    const { baseUrl } = await start({ serviceEndpoints: true });

    const response = await get(
      baseUrl,
      '/api/service/route-runs/00000000-0000-4000-8000-000000000000',
    );

    expect(response.status).toBe(404);
    expect(await code(response)).toBe('planning.run-unknown');
  });

  it('answer request.not-found outside the local environment, and read nothing', async () => {
    const { baseUrl, runs } = await start({ serviceEndpoints: false });

    const list = await get(baseUrl, routeRunsEndpoint.path);
    const one = await get(baseUrl, `/api/service/route-runs/${RUN_ID}`);

    expect([list.status, await code(list)]).toEqual([404, 'request.not-found']);
    expect([one.status, await code(one)]).toEqual([404, 'request.not-found']);
    expect(runs.reads).toBe(0);
  });
});

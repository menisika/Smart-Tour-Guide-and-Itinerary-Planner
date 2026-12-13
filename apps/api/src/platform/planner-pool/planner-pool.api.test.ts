import { Controller, Global, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  CLIENT_VERSION_HEADER,
  compatibilityEndpoint,
  defineEndpoint,
  errorEnvelopeSchema,
  livenessEndpoint,
  type PlanningAnswer,
  type PlanningProblem,
  planningAnswerSchema,
  planningProblemSchema,
} from '@promenade/contracts';
import { samplePlanningProblems } from '@promenade/contracts/testing';
import { currentPlannerConfig, planRoute } from '@promenade/planner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startApi } from '../../testing/start-api.ts';
import { APP_CONFIG } from '../config/app-config.ts';
import { Contract, Input, type InputOf } from '../http/index.ts';
import { PlannerPool, type PlannerPoolOptions } from './planner-pool.ts';
import { PlannerPoolModule } from './planner-pool.module.ts';
import { type Stage, stagedWorker } from './testing/stage.ts';

/**
 * The pool inside the running API: what the instance still answers while
 * every thread is planning (`NFR-13`), and what a client hears when the queue
 * is full.
 */

const CURRENT = { [CLIENT_VERSION_HEADER]: 'mobile/1.0.0' };

/**
 * The longest a request that computes nothing may take while the threads
 * plan. It is far above what such a request takes and far below a plan that
 * would block it: the threads are held until the answers below have arrived,
 * so a blocked server would not answer at all.
 */
const NORMAL_TIME_MS = 1000;

const [generated] = samplePlanningProblems(4104, 1);
if (generated === undefined) throw new Error('No problem was generated.');
/** A generated problem, naming the configuration the planner plans with today. */
const problem: PlanningProblem = {
  ...generated,
  versions: { ...generated.versions, plannerConfigId: currentPlannerConfig.id },
};

const planEndpoint = defineEndpoint({
  operationId: 'testPlan',
  method: 'POST',
  path: '/api/test/plan',
  summary: 'Test only.',
  body: planningProblemSchema,
  response: planningAnswerSchema,
});

/** The pool the test endpoint plans in; each test makes its own. */
let pool: PlannerPool;
let stage: Stage;
let app: NestExpressApplication | undefined;

@Controller()
class TestPlanController {
  @Contract(planEndpoint)
  async plan(@Input() input: InputOf<typeof planEndpoint>): Promise<PlanningAnswer> {
    const { answer } = await pool.plan(input.body);
    return answer;
  }
}

@Module({ controllers: [TestPlanController] })
class TestPlanModule {}

async function startWith(options: PlannerPoolOptions): Promise<string> {
  stage = stagedWorker();
  pool = new PlannerPool(options, stage.source);
  const started = await startApi({ extra: [TestPlanModule] });
  app = started.app;
  return started.baseUrl;
}

function requestPlan(baseUrl: string): Promise<Response> {
  return fetch(`${baseUrl}${planEndpoint.path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...CURRENT },
    body: JSON.stringify(problem),
  });
}

async function timed(request: Promise<Response>): Promise<{ response: Response; ms: number }> {
  const from = performance.now();
  const response = await request;
  await response.clone().arrayBuffer();
  return { response, ms: performance.now() - from };
}

afterEach(async () => {
  stage.release();
  await pool.close();
  await app?.close();
  app = undefined;
});

/**
 * A test here waits for a cold thread of the planner pool, as those of
 * `planner-pool.test.ts` do (#67): from sources Node.js strips the types of
 * the planner, the verifier and `contracts` in every new thread, which is CPU
 * time that grows with the load. Measured on 13 December 2026: under 0.7 s on
 * a quiet machine, up to 3.7 s at a load average of 33 to 44 on 14 cores, and
 * past the default five seconds on a busier one. The budget is about eight
 * times the slowest measured run; a hang still fails.
 */
vi.setConfig({ testTimeout: 30_000 });

describe('while every thread runs a long plan', () => {
  it('GET /health/live and a cheap request of the API answer within their normal time', async () => {
    const baseUrl = await startWith({ size: 2, queueLength: 0, timeoutSeconds: 60 });
    stage.hold();

    let answered = 0;
    const plans = [requestPlan(baseUrl), requestPlan(baseUrl)].map((plan) =>
      plan.then((response) => {
        answered += 1;
        return response;
      }),
    );
    await stage.whenBegun(2);
    expect(pool.load()).toMatchObject({ threads: 2, running: 2 });

    const live = await timed(fetch(`${baseUrl}${livenessEndpoint.path}`));
    const cheap = await timed(
      fetch(`${baseUrl}${compatibilityEndpoint.path}`, { headers: CURRENT }),
    );

    // Both threads were still planning when the two answers came.
    expect(answered).toBe(0);
    expect(pool.load()).toMatchObject({ running: 2 });

    expect(live.response.status).toBe(200);
    expect(await live.response.json()).toEqual({ status: 'ok' });
    expect(live.ms).toBeLessThan(NORMAL_TIME_MS);
    expect(cheap.response.status).toBe(200);
    expect(cheap.ms).toBeLessThan(NORMAL_TIME_MS);

    stage.release();
    for (const plan of plans) {
      const response = await plan;
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(JSON.stringify(planRoute(problem)));
    }
  });
});

describe('when the queue is full', () => {
  it('the request is answered 503 with the code server.busy in the envelope, without waiting', async () => {
    const baseUrl = await startWith({ size: 1, queueLength: 1, timeoutSeconds: 60 });
    stage.hold();

    const accepted = [requestPlan(baseUrl), requestPlan(baseUrl)];
    await stage.whenBegun(1);
    while (pool.load().waiting < 1) await new Promise((resolve) => setImmediate(resolve));

    const refused = await requestPlan(baseUrl);

    expect(refused.status).toBe(503);
    expect(errorEnvelopeSchema.parse(await refused.json()).error.code).toBe('server.busy');
    // The thread is still held: the refusal did not wait for it.
    expect(pool.load()).toMatchObject({ running: 1, waiting: 1 });

    stage.release();
    for (const plan of accepted) expect((await plan).status).toBe(200);
  });
});

describe('PlannerPoolModule', () => {
  @Global()
  @Module({
    providers: [
      {
        provide: APP_CONFIG,
        useValue: { plannerPool: { size: 1, queueLength: 0, timeoutSeconds: 60 } },
      },
    ],
    exports: [APP_CONFIG],
  })
  class TestConfigModule {}

  it('offers one pool with the numbers of the configuration, and stops its threads on shutdown', async () => {
    stage = stagedWorker();
    pool = new PlannerPool({ size: 1, queueLength: 0, timeoutSeconds: 60 }, stage.source);
    const moduleRef = await Test.createTestingModule({
      imports: [TestConfigModule, PlannerPoolModule],
    }).compile();
    const offered = moduleRef.get(PlannerPool);

    await expect(offered.plan(problem)).resolves.toMatchObject({ answer: planRoute(problem) });
    expect(offered.load()).toMatchObject({ threads: 1, started: 1 });

    await moduleRef.close();

    expect(offered.load()).toMatchObject({ threads: 0 });
    await expect(offered.plan(problem)).rejects.toThrow('The planner pool is closed.');
  });
});

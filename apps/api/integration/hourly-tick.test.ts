import type { AddressInfo } from 'node:net';

import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { SCHEDULER_HEADER, tickReportSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApi } from '../src/configure-api.ts';
import { applyMigrations } from '../src/migrate.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { ConfigModule } from '../src/platform/config/config.module.ts';
import { DatabaseModule } from '../src/platform/database/database.module.ts';
import { Database, sql } from '../src/platform/database/index.ts';
import { HttpBoundaryModule } from '../src/platform/http/http.module.ts';
import {
  SCHEDULER_CLOCK,
  SchedulerModule,
  SchedulerRegistry,
} from '../src/platform/scheduler/index.ts';
import { IDENTITY_PROVIDER } from '../src/ports/identity-provider/index.ts';
import { InMemoryIdentityProvider } from '../src/ports/identity-provider/testing/in-memory-identity-provider.ts';
import { JOB_EXECUTOR, JobLauncherModule } from '../src/ports/job-launcher/index.ts';
import { FaultyJobExecutor } from '../src/ports/job-launcher/testing/faulty-job-executor.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The hourly tick through the API, against the Postgres of the compose
 * environment (S1.3-07; ADR-0024, rule 3): fired by hand with the scheduler's
 * credential, it runs a registered task once in its hour however often it is
 * called, and a launch that fails is recorded and launched by the next tick.
 */
const SECRET = 'the-secret-of-the-local-scheduler';
const clock = { now: Date.parse('2030-01-07T10:05:00Z') };
const ran: Date[] = [];

@Module({})
class TestTasks implements OnModuleInit {
  constructor(@Inject(SchedulerRegistry) private readonly registry: SchedulerRegistry) {}

  onModuleInit(): void {
    this.registry.registerTask({
      taskId: 'test.in-request',
      every: 'hourly',
      work: {
        kind: 'in-request',
        run: (now) => {
          ran.push(now);
          return Promise.resolve();
        },
      },
    });
    this.registry.registerTask({
      taskId: 'test.daily-job',
      every: 'daily',
      work: { kind: 'job', target: { kind: 'job', name: 'environment-report', args: [] } },
    });
  }
}

describe('the hourly tick through the API', () => {
  let scratch: ScratchDatabase;
  let app: NestExpressApplication;
  let baseUrl: string;
  const executions = new RecordingJobExecutor();
  const executor = new FaultyJobExecutor(executions);

  const tick = async () => {
    const response = await fetch(`${baseUrl}/api/scheduler/tick`, {
      method: 'POST',
      headers: { [SCHEDULER_HEADER]: SECRET },
    });
    expect(response.status).toBe(200);
    return tickReportSchema.parse(await response.json());
  };

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    const config: AppConfig = {
      ...testConfig,
      databaseUrl: scratch.url,
      databaseUrlDirect: scratch.url,
      scheduler: { secret: SECRET },
    };
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule,
        DatabaseModule.forRoot('direct'),
        HttpBoundaryModule,
        AuthenticationModule,
        JobLauncherModule,
        SchedulerModule,
        TestTasks,
      ],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(IDENTITY_PROVIDER)
      .useValue(new InMemoryIdentityProvider())
      .overrideProvider(JOB_EXECUTOR)
      .useValue(executor)
      .overrideProvider(SCHEDULER_CLOCK)
      .useValue(() => clock.now)
      .compile();
    app = module.createNestApplication<NestExpressApplication>();
    app.useLogger(false);
    configureApi(app, config);
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await scratch.drop();
  });

  it('runs a registered task once, however often it is fired in the same hour', async () => {
    executor.inject({ kind: 'fail' });
    const first = await tick();
    clock.now += 20 * 60 * 1000;
    const again = await tick();
    clock.now += 30 * 60 * 1000;
    const late = await tick();

    expect(first.outcome).toBe('ticked');
    expect(again.outcome).toBe('already-ticked');
    expect(late.outcome).toBe('already-ticked');
    expect(ran).toEqual([new Date('2030-01-07T10:05:00Z')]);
    const hours = await app.get(Database).query<{ hour_start: Date }>(sql`
      select hour_start from platform.hourly_tick
    `);
    expect(hours.rows.map((row) => row.hour_start.toISOString())).toEqual([
      '2030-01-07T10:00:00.000Z',
    ]);
  });

  it('records a launch that failed, and the next tick launches it rather than losing it', async () => {
    const failed = await app.get(Database).query<{
      last_failure: string | null;
      last_dispatched_at: Date | null;
    }>(sql`
      select last_failure, last_dispatched_at from platform.scheduled_task where task_id = 'test.daily-job'
    `);
    expect(failed.rows[0]?.last_dispatched_at).toBeNull();
    expect(failed.rows[0]?.last_failure).toMatch(/refused/);
    expect(executions.started).toHaveLength(0);

    clock.now = Date.parse('2030-01-07T11:05:00Z');
    const next = await tick();

    expect(next.dispatched.map((one) => `${one.taskId} ${one.outcome}`)).toEqual([
      'test.in-request ran',
      'test.daily-job launched',
    ]);
    expect(executions.started.map((one) => one.target)).toEqual([
      { kind: 'job', name: 'environment-report', args: [] },
    ]);
    expect(ran).toHaveLength(2);
  });

  it('launches the worker and a registered job over the API, and no other', async () => {
    const launch = (body: unknown) =>
      fetch(`${baseUrl}/api/scheduler/launches`, {
        method: 'POST',
        headers: { [SCHEDULER_HEADER]: SECRET, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    const worker = await launch({ target: { kind: 'worker' }, idempotencyKey: 'smoke-worker' });
    const twice = await launch({ target: { kind: 'worker' }, idempotencyKey: 'smoke-worker' });
    const refused = await launch({ target: { kind: 'job', name: 'grant-roles', args: ['x'] } });

    expect(worker.status).toBe(202);
    const answer = (await worker.json()) as { launchId: string; launched: boolean };
    expect(answer.launched).toBe(true);
    expect(await twice.json()).toEqual({ launchId: answer.launchId, launched: false });
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'scheduler.job-unknown',
    );
    const state = await fetch(`${baseUrl}/api/scheduler/launches/${answer.launchId}`, {
      headers: { [SCHEDULER_HEADER]: SECRET },
    });
    expect(await state.json()).toMatchObject({ state: 'requested', target: { kind: 'worker' } });
    const unknown = await fetch(
      `${baseUrl}/api/scheduler/launches/00000000-0000-4000-8000-000000000000`,
      { headers: { [SCHEDULER_HEADER]: SECRET } },
    );
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
      'scheduler.launch-unknown',
    );
  });
});

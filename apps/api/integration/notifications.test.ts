import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type NotificationIntent, SCHEDULER_HEADER, tickReportSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configureApi } from '../src/configure-api.ts';
import { applyMigrations } from '../src/migrate.ts';
import {
  NOTIFICATIONS_API,
  type NotificationsApi,
  NotificationsModule,
} from '../src/modules/notifications/index.ts';
import { NOTIFICATIONS_CLOCK } from '../src/modules/notifications/internal/notifications-clock.ts';
import { AuthenticationModule } from '../src/platform/auth/index.ts';
import { APP_CONFIG, type AppConfig } from '../src/platform/config/app-config.ts';
import { ConfigModule } from '../src/platform/config/config.module.ts';
import { DatabaseModule } from '../src/platform/database/database.module.ts';
import { Database, sql, UnitOfWork } from '../src/platform/database/index.ts';
import { HttpBoundaryModule } from '../src/platform/http/http.module.ts';
import { SCHEDULER_CLOCK, SchedulerModule } from '../src/platform/scheduler/index.ts';
import { IDENTITY_PROVIDER } from '../src/ports/identity-provider/index.ts';
import { InMemoryIdentityProvider } from '../src/ports/identity-provider/testing/in-memory-identity-provider.ts';
import { JOB_EXECUTOR, JobLauncherModule } from '../src/ports/job-launcher/index.ts';
import { RecordingJobExecutor } from '../src/ports/job-launcher/testing/recording-job-executor.ts';
import { NOTIFIER } from '../src/ports/notifier/index.ts';
import { SmtpNotifier } from '../src/ports/notifier/smtp-notifier.adapter.ts';
import { FaultyNotifier } from '../src/ports/notifier/testing/faulty-notifier.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The notification outbox and its e-mail channel (S1.3-08; ADR-0020, points
 * 1, 2 and 5), against the Postgres and the mail catcher of the compose
 * environment: an intent is written in the transaction of its change,
 * delivered through the SMTP adapter right after the commit, and what failed
 * or was due later is delivered by the hourly tick, fired by hand over HTTP
 * with the scheduler's credential. Only the messages this file sent are read
 * from the catcher: each run writes to an address of its own.
 */
const SECRET = 'the-secret-of-the-local-scheduler';
const HOUR = 3_600_000;
const smtpUrl = `smtp://127.0.0.1:${process.env['PROMENADE_MAIL_SMTP_PORT'] ?? '1025'}`;
const mailApi = `http://127.0.0.1:${process.env['PROMENADE_MAIL_UI_PORT'] ?? '8025'}/api/v1`;
const address = `administrators-${randomUUID().slice(0, 8)}@promenade.test`;

interface CaughtMessage {
  readonly Subject: string;
  readonly MessageID: string;
  readonly To: readonly { readonly Address: string }[];
}

/** The messages the catcher holds for this file's address whose subject names the run. */
async function caught(heldRunId: string): Promise<readonly CaughtMessage[]> {
  const query = encodeURIComponent(`to:${address}`);
  const response = await fetch(`${mailApi}/search?query=${query}&limit=200`);
  expect(response.status).toBe(200);
  const found = (await response.json()) as { messages: CaughtMessage[] };
  return found.messages.filter((message) => message.Subject.startsWith(`Run ${heldRunId} `));
}

/** The catcher stores a message as it accepts it; this waits a little for a reader that came early. */
async function caughtSoon(heldRunId: string, count: number): Promise<readonly CaughtMessage[]> {
  for (let tries = 0; tries < 20; tries += 1) {
    const found = await caught(heldRunId);
    if (found.length >= count) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return caught(heldRunId);
}

const held = (heldRunId: string, dueAt?: Date): NotificationIntent => ({
  kind: 'run-held',
  recipient: { kind: 'administrators' },
  payload: {
    heldRunId,
    regionId: 'the-region-of-the-run',
    checkId: 'map',
    closures: { would: 41, limit: 20 },
    area: { areaId: 'the-area-of-the-run', wouldPerMille: 209, limitPerMille: 50 },
    consolePath: `/changes/held/${heldRunId}`,
  },
  ...(dueAt === undefined ? {} : { dueAt: dueAt.toISOString() }),
});

describe('the notification outbox and the e-mail channel', () => {
  let scratch: ScratchDatabase;
  let app: NestExpressApplication;
  let baseUrl: string;
  const clock = { now: Date.parse('2030-01-07T10:05:00Z') };
  const notifier = new FaultyNotifier(
    new SmtpNotifier({ url: smtpUrl, from: 'Promenade <notifications@promenade.test>' }),
  );
  // Each test a run of its own: unique in the catcher, whatever else it holds.
  const runOf = (n: number) => `${String(Date.now() % 1_000_000)}${String(n)}`;

  const tick = async () => {
    const response = await fetch(`${baseUrl}/api/scheduler/tick`, {
      method: 'POST',
      headers: { [SCHEDULER_HEADER]: SECRET },
    });
    expect(response.status).toBe(200);
    return tickReportSchema.parse(await response.json());
  };

  const outbox = async (heldRunId: string) =>
    (
      await app.get(Database).query<{
        attempts: number;
        delivered_at: Date | null;
        last_failure: string | null;
      }>(sql`
        select attempts, delivered_at, last_failure
          from notifications.outbox
         where payload ->> 'heldRunId' = ${heldRunId}
      `)
    ).rows;

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    const config: AppConfig = {
      ...testConfig,
      databaseUrl: scratch.url,
      databaseUrlDirect: scratch.url,
      scheduler: { secret: SECRET },
      notifications: {
        smtpUrl,
        from: 'Promenade <notifications@promenade.test>',
        alertEmail: address,
        language: 'en',
      },
    };
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule,
        DatabaseModule.forRoot('direct'),
        HttpBoundaryModule,
        AuthenticationModule,
        JobLauncherModule,
        SchedulerModule,
        NotificationsModule,
      ],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(IDENTITY_PROVIDER)
      .useValue(new InMemoryIdentityProvider())
      .overrideProvider(JOB_EXECUTOR)
      .useValue(new RecordingJobExecutor())
      .overrideProvider(SCHEDULER_CLOCK)
      .useValue(() => clock.now)
      .overrideProvider(NOTIFICATIONS_CLOCK)
      .useValue(() => clock.now)
      .overrideProvider(NOTIFIER)
      .useValue(notifier)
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

  const write = (intent: NotificationIntent) =>
    app
      .get(UnitOfWork)
      .run((tx) => app.get<NotificationsApi>(NOTIFICATIONS_API).enqueue(tx, intent));

  it('delivers an intent to the mail catcher right after its change commits', async () => {
    const run = runOf(1);
    await write(held(run));

    const messages = await caughtSoon(run, 1);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.Subject).toBe(`Run ${run} of the base is held: nothing of it was applied`);
    expect(messages[0]?.To.map((to) => to.Address)).toEqual([address]);
    expect(await outbox(run)).toEqual([
      expect.objectContaining({ attempts: 1, delivered_at: expect.any(Date) as Date }),
    ]);
  });

  it('sends nothing for a change that was rolled back, after the commit or at the tick', async () => {
    const run = runOf(2);
    await expect(
      app.get(UnitOfWork).run(async (tx) => {
        await app.get<NotificationsApi>(NOTIFICATIONS_API).enqueue(tx, held(run));
        throw new Error('The change failed after its intent was written.');
      }),
    ).rejects.toThrow('The change failed');

    clock.now += HOUR;
    const report = await tick();

    expect(report.dispatched).toContainEqual(
      expect.objectContaining({ taskId: 'notifications.outbox', outcome: 'ran' }),
    );
    expect(await outbox(run)).toEqual([]);
    expect(await caught(run)).toEqual([]);
  });

  it('leaves what a failing channel did not take for the next tick, which delivers it once', async () => {
    const run = runOf(3);
    notifier.inject({ kind: 'fail' });
    await write(held(run));

    expect(await caught(run)).toEqual([]);
    expect(await outbox(run)).toEqual([
      expect.objectContaining({
        attempts: 1,
        delivered_at: null,
        last_failure: 'The e-mail channel refused the message.',
      }),
    ]);

    clock.now += HOUR;
    await tick();
    clock.now += HOUR;
    await tick();
    clock.now += HOUR;
    await tick();

    expect(await caughtSoon(run, 1)).toHaveLength(1);
    expect(await outbox(run)).toEqual([
      expect.objectContaining({ attempts: 2, delivered_at: expect.any(Date) as Date }),
    ]);
  });

  it('does not send an entry due later before its time, and sends it at the first tick after', async () => {
    const run = runOf(4);
    // Due in two and a half hours: the commit and the next two ticks leave it.
    await write(held(run, new Date(clock.now + 2.5 * HOUR)));

    clock.now += HOUR;
    await tick();
    clock.now += HOUR;
    await tick();
    expect(await caught(run)).toEqual([]);
    expect(await outbox(run)).toEqual([
      expect.objectContaining({ attempts: 0, delivered_at: null }),
    ]);

    clock.now += HOUR;
    await tick();
    clock.now += HOUR;
    await tick();

    expect(await caughtSoon(run, 1)).toHaveLength(1);
    expect(await outbox(run)).toEqual([
      expect.objectContaining({ attempts: 1, delivered_at: expect.any(Date) as Date }),
    ]);
  });
});

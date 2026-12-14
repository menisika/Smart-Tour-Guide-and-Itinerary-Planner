import { Logger } from '@nestjs/common';
import type { NotificationIntent } from '@promenade/contracts';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { AppConfig } from '../../../platform/config/app-config.ts';
import type { Transaction } from '../../../platform/database/index.ts';
import { FaultyNotifier } from '../../../ports/notifier/testing/faulty-notifier.ts';
import { RecordingNotifier } from '../../../ports/notifier/testing/recording-notifier.ts';
import { testConfig } from '../../../testing/start-api.ts';
import { NotificationsService, type Outbox } from './notifications.service.ts';
import { MAX_ATTEMPTS, type OutboxEntry } from './outbox-store.ts';

interface Row {
  readonly id: string;
  readonly intent: NotificationIntent;
  readonly dueAt: number;
  attempts: number;
  claimedUntil: number | null;
  deliveredAt: number | null;
  abandonedAt: number | null;
  lastFailure: string | null;
}

/** The outbox in memory, with the same claims as the table's. */
class MemoryOutbox implements Outbox {
  readonly rows: Row[] = [];

  write(_tx: Transaction, intent: NotificationIntent, now: Date): Promise<string> {
    const id = String(this.rows.length + 1);
    this.rows.push({
      id,
      intent,
      dueAt: intent.dueAt === undefined ? now.getTime() : Date.parse(intent.dueAt),
      attempts: 0,
      claimedUntil: null,
      deliveredAt: null,
      abandonedAt: null,
      lastFailure: null,
    });
    return Promise.resolve(id);
  }

  claim(notificationId: string, now: Date): Promise<OutboxEntry | null> {
    const row = this.rows.find((one) => one.id === notificationId);
    return Promise.resolve(
      row !== undefined && this.claimable(row, now) ? this.take(row, now) : null,
    );
  }

  claimNext(after: string, now: Date): Promise<OutboxEntry | null> {
    const row = this.rows.find((one) => Number(one.id) > Number(after) && this.claimable(one, now));
    return Promise.resolve(row === undefined ? null : this.take(row, now));
  }

  delivered(notificationId: string, now: Date): Promise<void> {
    const row = this.rows.find((one) => one.id === notificationId);
    if (row !== undefined) {
      row.deliveredAt = now.getTime();
      row.claimedUntil = null;
    }
    return Promise.resolve();
  }

  failed(notificationId: string, failure: string, now: Date): Promise<void> {
    const row = this.rows.find((one) => one.id === notificationId);
    if (row !== undefined) {
      row.claimedUntil = null;
      row.lastFailure = failure;
      if (row.attempts >= MAX_ATTEMPTS) row.abandonedAt = now.getTime();
    }
    return Promise.resolve();
  }

  private claimable(row: Row, now: Date): boolean {
    return (
      row.deliveredAt === null &&
      row.abandonedAt === null &&
      row.dueAt <= now.getTime() &&
      (row.claimedUntil === null || row.claimedUntil <= now.getTime())
    );
  }

  private take(row: Row, now: Date): OutboxEntry {
    row.attempts += 1;
    row.claimedUntil = now.getTime() + 10 * 60 * 1000;
    return { notificationId: row.id, intent: row.intent, attempts: row.attempts };
  }
}

/** A transaction that commits when told, running its hooks then, or rolls back and runs none. */
class FakeTransaction {
  readonly hooks: (() => Promise<void> | void)[] = [];

  readonly tx = {
    query: () => Promise.reject(new Error('the memory outbox sends no statement')),
    afterCommit: (hook: () => Promise<void> | void) => {
      this.hooks.push(hook);
    },
    rollbackOnly: () => undefined,
  } as unknown as Transaction;

  async commit(): Promise<void> {
    for (const hook of this.hooks) await hook();
  }
}

const intent = (heldRunId: string, dueAt?: string): NotificationIntent => ({
  kind: 'run-held',
  recipient: { kind: 'administrators' },
  payload: {
    heldRunId,
    regionId: 'region',
    checkId: 'map',
    closures: { would: 41, limit: 20 },
    area: null,
    consolePath: `/changes/held/${heldRunId}`,
  },
  ...(dueAt === undefined ? {} : { dueAt }),
});

const config = (alertEmail: string | null): AppConfig => ({
  ...testConfig,
  notifications: { ...testConfig.notifications, alertEmail },
});

describe('the notification outbox', () => {
  const clock = { now: Date.parse('2030-01-07T10:05:00Z') };
  let outbox: MemoryOutbox;
  let sent: RecordingNotifier;
  let notifier: FaultyNotifier;
  let service: NotificationsService;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(() => {
    outbox = new MemoryOutbox();
    sent = new RecordingNotifier();
    notifier = new FaultyNotifier(sent);
    service = new NotificationsService(
      outbox,
      notifier,
      config('administrators@promenade.test'),
      () => clock.now,
    );
  });

  it('sends an intent after its transaction commits, to the address of the administrators', async () => {
    const transaction = new FakeTransaction();
    await service.enqueue(transaction.tx, intent('1'));

    expect(sent.emails).toEqual([]);
    await transaction.commit();

    expect(sent.emails).toEqual([
      expect.objectContaining({
        to: 'administrators@promenade.test',
        reference: '<notification-1@promenade.invalid>',
      }),
    ]);
    expect(outbox.rows[0]?.deliveredAt).toBe(clock.now);
  });

  it('sends nothing when the transaction is rolled back', async () => {
    const transaction = new FakeTransaction();
    await service.enqueue(transaction.tx, intent('1'));
    // Rolled back: the hooks never run, and the row never existed.
    outbox.rows.length = 0;

    expect(await service.deliverDue(new Date(clock.now))).toEqual({ delivered: 0, failed: 0 });
    expect(sent.emails).toEqual([]);
  });

  it('refuses an intent its schema does not allow', async () => {
    const transaction = new FakeTransaction();
    const free = {
      ...intent('1'),
      payload: { ...intent('1').payload, note: 'a person wrote this' },
    };

    await expect(
      service.enqueue(transaction.tx, free as unknown as NotificationIntent),
    ).rejects.toThrow();
    expect(outbox.rows).toEqual([]);
  });

  it('leaves what failed for the tick, which sends it once', async () => {
    notifier.inject({ kind: 'fail' });
    const transaction = new FakeTransaction();
    await service.enqueue(transaction.tx, intent('1'));
    await transaction.commit();

    expect(sent.emails).toEqual([]);
    expect(outbox.rows[0]).toMatchObject({ attempts: 1, deliveredAt: null });

    expect(await service.deliverDue(new Date(clock.now))).toEqual({ delivered: 1, failed: 0 });
    expect(await service.deliverDue(new Date(clock.now + 3_600_000))).toEqual({
      delivered: 0,
      failed: 0,
    });
    expect(sent.emails).toHaveLength(1);
    expect(outbox.rows[0]).toMatchObject({ attempts: 2 });
  });

  it('sends an entry due later only once it is due', async () => {
    const transaction = new FakeTransaction();
    await service.enqueue(transaction.tx, intent('1', '2030-01-07T12:30:00Z'));
    await transaction.commit();

    expect(await service.deliverDue(new Date('2030-01-07T11:05:00Z'))).toEqual({
      delivered: 0,
      failed: 0,
    });
    expect(await service.deliverDue(new Date('2030-01-07T13:05:00Z'))).toEqual({
      delivered: 1,
      failed: 0,
    });
    expect(sent.emails).toHaveLength(1);
  });

  it('stops at the first failure of the channel, and goes past an entry that has no address', async () => {
    const transaction = new FakeTransaction();
    for (const run of ['1', '2', '3'])
      await service.enqueue(transaction.tx, intent(run, '2030-01-08T00:00:00Z'));
    notifier.inject({ kind: 'fail' });

    expect(await service.deliverDue(new Date('2030-01-08T01:05:00Z'))).toEqual({
      delivered: 0,
      failed: 1,
    });
    expect(notifier.calls).toHaveLength(1);

    const unaddressed = new NotificationsService(outbox, notifier, config(null), () => clock.now);
    expect(await unaddressed.deliverDue(new Date('2030-01-08T02:05:00Z'))).toEqual({
      delivered: 0,
      failed: 3,
    });
    expect(outbox.rows.map((row) => row.lastFailure)).toEqual([
      expect.stringContaining('PROMENADE_ALERT_EMAIL'),
      expect.stringContaining('PROMENADE_ALERT_EMAIL'),
      expect.stringContaining('PROMENADE_ALERT_EMAIL'),
    ]);
  });

  it('gives an entry up after it failed as often as the limit allows', async () => {
    const transaction = new FakeTransaction();
    await service.enqueue(transaction.tx, intent('1', '2030-01-08T00:00:00Z'));
    notifier.inject({ kind: 'fail' }, Infinity);

    for (let hour = 1; hour <= MAX_ATTEMPTS + 2; hour += 1) {
      await service.deliverDue(new Date(Date.parse('2030-01-08T00:05:00Z') + hour * 3_600_000));
    }

    expect(outbox.rows[0]).toMatchObject({ attempts: MAX_ATTEMPTS });
    expect(outbox.rows[0]?.abandonedAt).not.toBeNull();
  });
});

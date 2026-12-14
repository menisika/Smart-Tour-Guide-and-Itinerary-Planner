import {
  type NotificationIntent,
  notificationIntentSchema,
  type NotificationKind,
} from '@promenade/contracts';

import { type Database, sql, type Transaction } from '../../../platform/database/index.ts';

/** An entry of the outbox, claimed by the process that sends it. */
export interface OutboxEntry {
  readonly notificationId: string;
  readonly intent: NotificationIntent;
  /** The sendings tried, this one included. */
  readonly attempts: number;
}

interface EntryRow {
  notification_id: string;
  kind: NotificationKind;
  recipient: unknown;
  payload: unknown;
  due_at: Date;
  attempts: number;
}

/**
 * How long a claim holds an entry for the process that sends it. A sending
 * ends well within it — the channel's own time limits are seconds —, and a
 * claim left by a process that died expires, so the next tick sends it.
 */
export const CLAIM_MINUTES = 10;

/** After this many sendings that failed, an entry is no longer tried: three days of hourly ticks. */
export const MAX_ATTEMPTS = 72;

function clipped(failure: string): string {
  const text = failure.trim() === '' ? 'failed without a reason' : failure;
  return text.length <= 2000 ? text : `${text.slice(0, 1999)}…`;
}

function entryOf(row: EntryRow): OutboxEntry {
  return {
    notificationId: row.notification_id,
    intent: notificationIntentSchema.parse({
      kind: row.kind,
      recipient: row.recipient,
      payload: row.payload,
      dueAt: row.due_at.toISOString(),
    }),
    attempts: row.attempts,
  };
}

/**
 * The outbox of notifications (`notifications.outbox`; ADR-0020, point 1).
 * Every instant is the caller's clock, never the database's, so that a test
 * moves time. A claim is a single statement that skips rows another process
 * holds, so that one entry is never sent by two at once.
 */
export class OutboxStore {
  constructor(private readonly database: Pick<Database, 'query'>) {}

  /** Writes an intent in the caller's transaction; due at once unless it says when. */
  async write(tx: Transaction, intent: NotificationIntent, now: Date): Promise<string> {
    const dueAt = intent.dueAt === undefined ? now : new Date(intent.dueAt);
    const written = await tx.query<{ notification_id: string }>(sql`
      insert into notifications.outbox (kind, recipient, payload, created_at, due_at)
      values (${intent.kind}, ${JSON.stringify(intent.recipient)}::jsonb,
              ${JSON.stringify(intent.payload)}::jsonb, ${now}, ${dueAt})
      returning notification_id::text as notification_id
    `);
    const [row] = written.rows;
    if (row === undefined) throw new Error('The outbox wrote no row.');
    return row.notification_id;
  }

  /** Claims one entry when it is waiting and due at `now`; `null` otherwise. */
  async claim(notificationId: string, now: Date): Promise<OutboxEntry | null> {
    const claimed = await this.database.query<EntryRow>(sql`
      update notifications.outbox
         set claimed_until = ${now}::timestamptz + make_interval(mins => ${CLAIM_MINUTES}),
             attempts = attempts + 1,
             last_attempt_at = ${now}
       where notification_id = ${notificationId}::bigint
         and delivered_at is null and abandoned_at is null
         and due_at <= ${now}
         and (claimed_until is null or claimed_until <= ${now})
      returning notification_id::text as notification_id, kind, recipient, payload, due_at, attempts
    `);
    const [row] = claimed.rows;
    return row === undefined ? null : entryOf(row);
  }

  /**
   * Claims the first entry after `after`, by identifier, that is waiting and
   * due at `now`: what the hourly tick goes through, one at a time.
   */
  async claimNext(after: string, now: Date): Promise<OutboxEntry | null> {
    const claimed = await this.database.query<EntryRow>(sql`
      update notifications.outbox
         set claimed_until = ${now}::timestamptz + make_interval(mins => ${CLAIM_MINUTES}),
             attempts = attempts + 1,
             last_attempt_at = ${now}
       where notification_id = (
               select notification_id
                 from notifications.outbox
                where delivered_at is null and abandoned_at is null
                  and due_at <= ${now}
                  and (claimed_until is null or claimed_until <= ${now})
                  and notification_id > ${after}::bigint
                order by notification_id
                limit 1
                  for update skip locked)
      returning notification_id::text as notification_id, kind, recipient, payload, due_at, attempts
    `);
    const [row] = claimed.rows;
    return row === undefined ? null : entryOf(row);
  }

  /** The channel took the entry. */
  async delivered(notificationId: string, now: Date): Promise<void> {
    await this.database.query(sql`
      update notifications.outbox
         set delivered_at = ${now}, claimed_until = null
       where notification_id = ${notificationId}::bigint
    `);
  }

  /**
   * The sending failed: the entry waits for the next tick, or, after
   * {@link MAX_ATTEMPTS} sendings, is no longer tried.
   */
  async failed(notificationId: string, failure: string, now: Date): Promise<void> {
    await this.database.query(sql`
      update notifications.outbox
         set claimed_until = null,
             last_failure = ${clipped(failure)},
             abandoned_at = case when attempts >= ${MAX_ATTEMPTS} then ${now}::timestamptz end
       where notification_id = ${notificationId}::bigint
    `);
  }
}

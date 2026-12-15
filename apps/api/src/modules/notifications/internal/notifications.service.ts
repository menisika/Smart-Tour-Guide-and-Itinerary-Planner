import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type NotificationIntent,
  notificationIntentSchema,
  type NotificationRecipient,
} from '@promenade/contracts';

import { APP_CONFIG, type AppConfig } from '../../../platform/config/app-config.ts';
import type { Transaction } from '../../../platform/database/index.ts';
import { NOTIFIER, type Notifier, NotifierError } from '../../../ports/notifier/index.ts';
import type { NotificationsApi } from '../notifications.api.ts';
import { emailWords } from './messages.ts';
import { NOTIFICATIONS_CLOCK, type NotificationsClock } from './notifications-clock.ts';
import type { OutboxEntry, OutboxStore } from './outbox-store.ts';

/** What the service asks of the outbox: its table, or memory in a test. */
export type Outbox = Pick<OutboxStore, 'write' | 'claim' | 'claimNext' | 'delivered' | 'failed'>;

/** The outbox, as the module's providers bind it. */
export const OUTBOX_STORE = Symbol('OutboxStore');

/** At most this many entries are sent by one tick: the tick's request stays short (ADR-0024, rule 2). */
export const ENTRIES_PER_TICK = 50;

/** No address is known for a recipient: the entry, not the channel, is at fault. */
class NoAddressError extends Error {
  constructor(recipient: NotificationRecipient) {
    super(
      `No address for "${recipient.kind}": PROMENADE_ALERT_EMAIL is not set. The entry waits until it is.`,
    );
    this.name = 'NoAddressError';
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What one sending came to. */
type Sent = 'delivered' | 'entry-failed' | 'channel-failed';

/**
 * The notification outbox (ADR-0020, points 1, 2, 4 and 5).
 *
 * - **Written with the change.** `enqueue` writes the intent in the caller's
 *   transaction: a change rolled back leaves no intent, so nobody is told of
 *   it.
 * - **Delivered after the commit, in the same request.** A hook of the
 *   transaction sends the entry through the `Notifier` port once it has
 *   committed — still inside the request or the job that wrote it, never
 *   after its response (ADR-0024, rule 2).
 * - **Picked up by the hourly tick** when its channel failed or it is due
 *   later (`deliverDue`), each entry sent once: it is claimed before it is
 *   sent, so a tick and a request, or two ticks, never send it twice.
 */
@Injectable()
export class NotificationsService implements NotificationsApi {
  private readonly logger = new Logger('Notifications');

  constructor(
    @Inject(OUTBOX_STORE) private readonly outbox: Outbox,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(NOTIFICATIONS_CLOCK) private readonly clock: NotificationsClock,
  ) {}

  async enqueue(
    tx: Transaction,
    intent: NotificationIntent,
  ): Promise<{ readonly notificationId: string }> {
    const checked = notificationIntentSchema.parse(intent);
    const notificationId = await this.outbox.write(tx, checked, new Date(this.clock()));
    tx.afterCommit(() => this.deliver(notificationId));
    return { notificationId };
  }

  /** Sends one entry, if it is due and nobody else is sending it: right after the commit that wrote it. */
  async deliver(notificationId: string): Promise<void> {
    const now = new Date(this.clock());
    const entry = await this.outbox.claim(notificationId, now);
    if (entry !== null) await this.send(entry, now);
  }

  /**
   * Sends what is due at `now` and was not delivered — what failed and what
   * was due later —, at most {@link ENTRIES_PER_TICK}; stops at the first
   * failure of the channel, which the next tick tries again. The task of the
   * hourly tick.
   */
  async deliverDue(now: Date): Promise<{ readonly delivered: number; readonly failed: number }> {
    let after = '0';
    let delivered = 0;
    let failed = 0;
    for (let sent = 0; sent < ENTRIES_PER_TICK; sent += 1) {
      const entry = await this.outbox.claimNext(after, now);
      if (entry === null) break;
      after = entry.notificationId;
      const outcome = await this.send(entry, now);
      if (outcome === 'delivered') delivered += 1;
      else failed += 1;
      if (outcome === 'channel-failed') break;
    }
    return { delivered, failed };
  }

  private async send(entry: OutboxEntry, now: Date): Promise<Sent> {
    const { intent, notificationId } = entry;
    try {
      const to = this.addressOf(intent.recipient);
      const words = emailWords(intent, this.config.notifications.language);
      await this.notifier.sendEmail({
        to,
        subject: words.subject,
        text: words.text,
        reference: `<notification-${notificationId}@promenade.invalid>`,
      });
    } catch (error) {
      await this.outbox.failed(notificationId, messageOf(error), now);
      this.logger.warn(
        `notifications.failed id=${notificationId} kind=${intent.kind} attempts=${String(entry.attempts)}: ${messageOf(error)}`,
      );
      return error instanceof NotifierError ? 'channel-failed' : 'entry-failed';
    }
    await this.outbox.delivered(notificationId, now);
    this.logger.log(`notifications.delivered id=${notificationId} kind=${intent.kind}`);
    return 'delivered';
  }

  private addressOf(recipient: NotificationRecipient): string {
    const addresses: Readonly<Record<NotificationRecipient['kind'], string | null>> = {
      administrators: this.config.notifications.alertEmail,
    };
    const address = addresses[recipient.kind];
    if (address === null) throw new NoAddressError(recipient);
    return address;
  }
}

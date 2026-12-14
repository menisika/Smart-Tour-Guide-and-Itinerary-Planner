import type { NotificationIntent } from '@promenade/contracts';

import type { Transaction } from '../../platform/database/index.ts';

/**
 * The notification outbox (ADR-0020, points 1, 2, 4, 5): the one way a
 * module notifies anyone. An intent is written to the outbox in the
 * transaction of the change that causes it — a rolled-back change sends
 * nothing —, delivered through the `Notifier` port right after that
 * transaction commits, within the same request or job, and, when its channel
 * failed or it is due later, by the hourly tick. No module reaches a channel
 * of the port but this one.
 */
export interface NotificationsApi {
  /** Writes the intent to the outbox in the caller's transaction. */
  enqueue(
    tx: Transaction,
    intent: NotificationIntent,
  ): Promise<{ readonly notificationId: string }>;
}
export const NOTIFICATIONS_API = Symbol('NotificationsApi');

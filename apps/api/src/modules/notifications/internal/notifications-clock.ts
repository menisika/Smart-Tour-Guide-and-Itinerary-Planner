/**
 * The time the outbox reads when it writes and delivers inside a request, in
 * milliseconds since the epoch. Read when it is called and never on a timer;
 * tests bind a clock they move. The hourly tick passes its own time.
 */
export type NotificationsClock = () => number;
export const NOTIFICATIONS_CLOCK = Symbol('NotificationsClock');

export const systemNotificationsClock: NotificationsClock = () => Date.now();

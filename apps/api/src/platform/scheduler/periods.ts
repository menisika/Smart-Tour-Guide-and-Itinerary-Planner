import type { Every } from './scheduler-registry.ts';

/** The start of the hour an instant falls in, in UTC. */
export function hourOf(instant: Date): Date {
  const hour = new Date(instant.getTime());
  hour.setUTCMinutes(0, 0, 0);
  return hour;
}

/** The day of an ISO week's Monday, counted in days since the epoch. */
function isoWeekOf(instant: Date): number {
  const days = Math.floor(instant.getTime() / 86_400_000);
  // The epoch was a Thursday: Monday is three days before.
  return Math.floor((days + 3) / 7);
}

/**
 * The period an instant falls in, as a text two instants share exactly when
 * they fall in one period: the hour, the day, the ISO week (from Monday) or
 * the month, in UTC.
 */
export function periodOf(every: Every, instant: Date): string {
  const iso = instant.toISOString();
  switch (every) {
    case 'hourly':
      return iso.slice(0, 13);
    case 'daily':
      return iso.slice(0, 10);
    case 'weekly':
      return `week ${String(isoWeekOf(instant))}`;
    case 'monthly':
      return iso.slice(0, 7);
  }
}

/**
 * A task is due when it was never dispatched, or when its period has turned
 * since it last was: once in each period, however often the tick comes, and
 * one hour that was missed is caught up by the next tick, once.
 */
export function isDue(every: Every, lastDispatchedAt: Date | null, now: Date): boolean {
  if (lastDispatchedAt === null) return true;
  return periodOf(every, lastDispatchedAt) !== periodOf(every, now) && now > lastDispatchedAt;
}

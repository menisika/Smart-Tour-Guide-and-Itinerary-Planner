/**
 * The time the tick reads, in milliseconds since the epoch. It is read when
 * the tick is called and never on a timer; tests bind a clock they move.
 */
export type SchedulerClock = () => number;
export const SCHEDULER_CLOCK = Symbol('SchedulerClock');

export const systemSchedulerClock: SchedulerClock = () => Date.now();

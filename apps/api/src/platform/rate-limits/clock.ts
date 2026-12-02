/**
 * The time the limits count by, in milliseconds since the epoch. It is asked
 * on a request and never on a timer; tests bind a clock they move.
 */
export type Clock = () => number;

export const RATE_LIMIT_CLOCK = Symbol('RateLimitClock');

export const systemClock: Clock = () => Date.now();

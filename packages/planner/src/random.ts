/**
 * The seeded generator of the search (ADR-0006, point 2). It is built from
 * `Math.imul`, shifts, exclusive-or and the addition of 32-bit integers, each
 * of which gives the same bits on every JavaScript engine. Nothing in the
 * planner draws a number from anywhere else.
 */
export interface Generator {
  /** The next whole number from 0 to 2³² − 1. */
  readonly next: () => number;
  /**
   * The next whole number from 0 to `bound` − 1, for a bound from 1 to 65 536.
   * It is the upper half of the next number times the bound, shifted back:
   * no remainder and no division are involved.
   */
  readonly below: (bound: number) => number;
}

/** The increment of the generator: the odd constant of mulberry32. */
const STEP = 0x6d2b79f5;
/** An odd multiplier that spreads the option number over all 32 bits. */
const OPTION_SPREAD = 0x9e3779b1;
const HALF_WORD = 16;

/** Mixes 32 bits so that every bit of the input reaches every bit of the output. */
function mixed(state: number): number {
  let value = Math.imul(state ^ (state >>> 15), state | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return (value ^ (value >>> 14)) >>> 0;
}

/**
 * The generator of one planning run, seeded from the hash of the request and
 * the option number (`RTE-8`): the same two numbers always give the same
 * sequence, and another option gives another.
 */
export function seededGenerator(requestHash: number, optionNumber: number): Generator {
  // The option number is spread first, so that options 0 and 1 of one request
  // do not start one step apart on the same sequence.
  let state = mixed((requestHash ^ Math.imul(optionNumber + 1, OPTION_SPREAD)) >>> 0);

  const next = (): number => {
    state = (state + STEP) >>> 0;
    return mixed(state);
  };

  return {
    next,
    below: (bound) => Math.imul(next() >>> HALF_WORD, bound) >>> HALF_WORD,
  };
}

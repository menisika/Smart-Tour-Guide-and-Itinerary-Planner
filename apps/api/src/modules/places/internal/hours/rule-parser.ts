import OpeningHours from 'opening_hours';

import type { Span } from './spans.ts';

/**
 * The one place that calls the standard parser of opening hours
 * (`opening_hours`; ADR-0029, point 1).
 *
 * The parser reads every date through the local clock of the process: it asks
 * a date for its hours and its day, and builds a date from a year, a month, a
 * day and minutes. In a process whose zone changes its clock it therefore
 * answers differently on the night of the change — an opening at 02:30
 * becomes 03:30 where that night has no 02:30. A city's hours may not depend
 * on where they are computed, so the parser runs here against a date whose
 * local clock is a clock that never changes: for as long as one call of the
 * parser lasts, the `Date` it finds is {@link WallClockDate}. The call is
 * synchronous, so no other code runs in between, and the runtime's `Date` is
 * put back whatever happens.
 *
 * What goes in and comes out is a wall time in whole seconds, as
 * `city-clock.ts` counts it; which instants those are in the city is decided
 * there, from the city's zone.
 */
const RuntimeDate = Date;

/** A date whose local clock is UTC: what it shows never jumps and never repeats. */
class WallClockDate extends RuntimeDate {
  constructor(...parts: unknown[]) {
    if (parts.length === 0) super();
    else if (parts.length === 1) super(parts[0] as number | string | Date);
    else super(RuntimeDate.UTC(...(parts as Parameters<typeof RuntimeDate.UTC>)));
  }

  override getFullYear(): number {
    return this.getUTCFullYear();
  }
  override getMonth(): number {
    return this.getUTCMonth();
  }
  override getDate(): number {
    return this.getUTCDate();
  }
  override getDay(): number {
    return this.getUTCDay();
  }
  override getHours(): number {
    return this.getUTCHours();
  }
  override getMinutes(): number {
    return this.getUTCMinutes();
  }
  override getSeconds(): number {
    return this.getUTCSeconds();
  }
  override getMilliseconds(): number {
    return this.getUTCMilliseconds();
  }
  override getTimezoneOffset(): number {
    return 0;
  }
  override setFullYear(...parts: Parameters<Date['setFullYear']>): number {
    return this.setUTCFullYear(...parts);
  }
  override setMonth(...parts: Parameters<Date['setMonth']>): number {
    return this.setUTCMonth(...parts);
  }
  override setDate(...parts: Parameters<Date['setDate']>): number {
    return this.setUTCDate(...parts);
  }
  override setHours(...parts: Parameters<Date['setHours']>): number {
    return this.setUTCHours(...parts);
  }
  override setMinutes(...parts: Parameters<Date['setMinutes']>): number {
    return this.setUTCMinutes(...parts);
  }
  override setSeconds(...parts: Parameters<Date['setSeconds']>): number {
    return this.setUTCSeconds(...parts);
  }
  override setMilliseconds(...parts: Parameters<Date['setMilliseconds']>): number {
    return this.setUTCMilliseconds(...parts);
  }
}

function onTheWallClock<Result>(work: () => Result): Result {
  const outside = globalThis.Date;
  globalThis.Date = WallClockDate as unknown as DateConstructor;
  try {
    return work();
  } finally {
    globalThis.Date = outside;
  }
}

/**
 * The rule as the parser writes it back — one spelling for every way a source
 * may have written it — or `null` when the parser cannot read it.
 *
 * Only the spelling comes from this reading. The parser refuses a rule that
 * names holidays unless it is told a place whose table of holidays it has
 * compiled in, so it is given the stand-in its own documentation offers for
 * callers that do not care (`null`); no opening time is ever taken from a
 * parser that was told a place — see {@link openTimes}.
 */
export function canonicalRule(text: string): string | null {
  try {
    return onTheWallClock(() => new OpeningHours(text, null).prettifyValue());
  } catch {
    return null;
  }
}

/** What a rule says of a stretch of time. */
export interface OpenTimes {
  /** When it says "open", in ascending order. */
  readonly open: Span[];
  /** Whether it calls some of the time unknown: "by appointment", "on request". */
  readonly unsure: boolean;
}

/**
 * What the rule says between two wall times, or `null` when the parser cannot
 * read the rule.
 *
 * The parser is told no place. A rule that still names public or school
 * holidays is refused by it then, instead of being answered from the table
 * compiled into it (ADR-0029, point 1), and a time written as sunrise or
 * sunset would be answered with a constant it makes up — which is why
 * `holiday-rules.ts` lets neither through.
 *
 * A time the rule itself calls unknown is not a time the Place is open; that
 * there was one is told apart, for the caller to decide what a rule with
 * nothing but such times is worth.
 */
export function openTimes(rule: string, from: number, to: number): OpenTimes | null {
  try {
    return onTheWallClock(() => {
      const intervals = new OpeningHours(rule).getOpenIntervals(
        new WallClockDate(from * 1000),
        new WallClockDate(to * 1000),
      );

      return {
        open: intervals
          .filter(([, , unknown]) => !unknown)
          .map(([opens, closes]) => ({
            from: Math.round(opens.getTime() / 1000),
            to: Math.round(closes.getTime() / 1000),
          })),
        unsure: intervals.some(([, , unknown]) => unknown),
      };
    });
  } catch {
    return null;
  }
}

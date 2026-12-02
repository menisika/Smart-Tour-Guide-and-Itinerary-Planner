import { SECONDS_PER_DAY } from './civil-day.ts';

/**
 * The wall clock of a city over a stretch of days, read from its time zone —
 * data of the city (ADR-0029, point 1) — and never from the zone of the
 * process: the zone is named in every question put to the runtime.
 *
 * A time on a wall clock is counted here as the seconds that the same reading
 * would be on a clock that never changes: `2027-03-01 10:00` is the number of
 * seconds from `1970-01-01 00:00` to it, whatever the zone. An instant is
 * whole seconds since the Unix epoch.
 */
export interface CityClock {
  /**
   * The instant at which the wall clock of the city shows the given time.
   *
   * - A time the clock shows twice, when it is set back, is its first showing.
   * - A time the clock never shows, when it is set forward, is the instant of
   *   the change: an opening written for 02:30 on the night the clock jumps
   *   from 02:00 to 03:00 starts when the clock shows 03:00.
   *
   * So a later wall time is never an earlier instant.
   */
  instantOf(wallSeconds: number): number;
}

/** A stretch of instants over which the wall clock is a constant number of seconds ahead of UTC. */
interface Stretch {
  /** The first instant of the stretch. */
  readonly from: number;
  readonly offset: number;
}

/** Further than any zone is from UTC, on both sides of the days asked for. */
const MARGIN = 2 * SECONDS_PER_DAY;
/** No zone has changed its clock twice within an hour; a change found is narrowed to its second. */
const STEP = 3600;

function offsetReader(timeZone: string): (instant: number) => number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });

  return (instant) => {
    const shown: Record<string, number> = {};
    for (const part of format.formatToParts(instant * 1000)) shown[part.type] = Number(part.value);

    const wall = Date.UTC(
      shown['year'] ?? 0,
      (shown['month'] ?? 1) - 1,
      shown['day'],
      shown['hour'],
      shown['minute'],
      shown['second'],
    );
    return wall / 1000 - instant;
  };
}

/**
 * The clock of the zone for wall times between the two given, with a margin
 * of two days on both sides. Throws a `RangeError` for a zone the runtime
 * does not know.
 */
export function cityClock(timeZone: string, firstWall: number, lastWall: number): CityClock {
  const offsetAt = offsetReader(timeZone);
  const start = firstWall - MARGIN;
  const end = lastWall + MARGIN;

  const stretches: Stretch[] = [{ from: start, offset: offsetAt(start) }];
  for (let instant = start + STEP; instant < end + STEP; instant += STEP) {
    const reached = offsetAt(instant);
    let known = stretches.at(-1) ?? { from: start, offset: reached };
    let since = instant - STEP;

    // The clock was changed after `since`: find the first second it shows the new time.
    while (known.offset !== reached) {
      let before = since;
      let after = instant;
      while (after - before > 1) {
        const middle = before + Math.floor((after - before) / 2);
        if (offsetAt(middle) === known.offset) before = middle;
        else after = middle;
      }
      known = { from: after, offset: offsetAt(after) };
      stretches.push(known);
      since = after;
    }
  }

  return {
    instantOf(wallSeconds) {
      for (let index = 0; index < stretches.length; index += 1) {
        const stretch = stretches[index];
        if (stretch === undefined) break;

        const instant = wallSeconds - stretch.offset;
        // Earlier stretches did not hold the time, and this one starts after it:
        // the clock was set forward over it.
        if (index > 0 && instant < stretch.from) return stretch.from;

        const next = stretches[index + 1];
        if (next === undefined || instant < next.from) return instant;
      }

      // Unreachable: there is always a first stretch, and the last one has no end.
      throw new Error('The clock of the city has no stretch of time.');
    },
  };
}

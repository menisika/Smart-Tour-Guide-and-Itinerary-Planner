/**
 * The clock of a city (ADR-0029, point 5): an instant is sent as whole seconds
 * since the Unix epoch, and is shown and entered by the clock on the wall of
 * the city — its time zone is data of the city (`timeZone` of the listing) —
 * never by the clock of the device.
 *
 * The offsets come from the time zone data of the JavaScript engine, through
 * `Intl`; nothing here knows a zone by name.
 */

/** What a clock on a wall shows: a day of the calendar and a time of day. */
export interface WallClock {
  readonly year: number;
  /** 1 to 12. */
  readonly month: number;
  readonly day: number;
  /** 0 to 23. */
  readonly hour: number;
  readonly minute: number;
}

export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const SECONDS_PER_DAY = 86_400;

const formats = new Map<string, Intl.DateTimeFormat>();

function formatOf(timeZone: string): Intl.DateTimeFormat {
  let format = formats.get(timeZone);
  if (format === undefined) {
    // The Gregorian calendar and Latin digits, whatever the device prefers:
    // the parts are read as numbers and never shown.
    format = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formats.set(timeZone, format);
  }
  return format;
}

/** What the clock of `timeZone` shows at an instant. */
export function wallClockAt(epochSeconds: number, timeZone: string): WallClock {
  const read = { year: 0, month: 0, day: 0, hour: 0, minute: 0 };
  for (const part of formatOf(timeZone).formatToParts(epochSeconds * 1000)) {
    if (part.type in read) read[part.type as keyof typeof read] = Number(part.value);
  }
  return read;
}

/**
 * How many days of the calendar of `timeZone` lie from the day of `from` to
 * the day of `to`: 0 on the same day, 1 on the next, whatever their hours.
 */
export function daysBetween(from: number, to: number, timeZone: string): number {
  const dayOf = (epochSeconds: number) => {
    const { year, month, day } = wallClockAt(epochSeconds, timeZone);
    return Date.UTC(year, month - 1, day) / 1000 / SECONDS_PER_DAY;
  };
  return dayOf(to) - dayOf(from);
}

/** The instant a clock in Greenwich would show `wall` at. */
function asIfUtc(wall: WallClock): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) / 1000;
}

/**
 * The instant at which the clock of `timeZone` shows `wall`.
 *
 * A time the clock shows twice — the hour repeated when it is set back — is
 * read as the earlier of the two; a time it never shows — the hour skipped
 * when it is set forward — as the instant that long after the change.
 */
export function instantOf(wall: WallClock, timeZone: string): number {
  const wanted = asIfUtc(wall);
  // The offset of the zone at an instant: what its clock shows, less the instant.
  const offsetAt = (instant: number) => asIfUtc(wallClockAt(instant, timeZone)) - instant;

  // Offsets differ by at most a day; the offsets on either side of the wanted
  // time are the only two candidates.
  const before = wanted - offsetAt(wanted - SECONDS_PER_DAY);
  const after = wanted - offsetAt(wanted + SECONDS_PER_DAY);
  const candidates = before <= after ? [before, after] : [after, before];
  for (const candidate of candidates) {
    if (asIfUtc(wallClockAt(candidate, timeZone)) === wanted) return candidate;
  }
  // The clock never shows this time: it was set forward over it.
  return Math.max(before, after);
}

/** The instant the clock of `timeZone` shows the same time of day, `days` later. */
export function sameTimeAfterDays(epochSeconds: number, timeZone: string, days: number): number {
  const wall = wallClockAt(epochSeconds, timeZone);
  // `Date.UTC` carries a day beyond the end of a month into the next one.
  const moved = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + days));
  return instantOf(
    {
      year: moved.getUTCFullYear(),
      month: moved.getUTCMonth() + 1,
      day: moved.getUTCDate(),
      hour: wall.hour,
      minute: wall.minute,
    },
    timeZone,
  );
}

/** The first instant at or after `epochSeconds` that is a whole number of steps. */
export function roundUpTo(epochSeconds: number, stepSeconds: number): number {
  return Math.ceil(epochSeconds / stepSeconds) * stepSeconds;
}

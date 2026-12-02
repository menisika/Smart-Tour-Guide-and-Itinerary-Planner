import type { CityVersionManifest, CityVersionPlace, Hours } from '@promenade/contracts';

const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_WEEK = 7 * SECONDS_PER_DAY;

/** The time an Outing can take place in: from its start to the end of its time budget. */
export interface OutingWindow {
  readonly startAt: number;
  readonly endAt: number;
}

/** How far ahead of UTC the clocks of a time zone are at an instant, in seconds. */
function offsetSeconds(timeZone: string, instantSeconds: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instantSeconds * 1000));
  const part = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((one) => one.type === type)?.value ?? '0');
  const shown = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );

  return Math.round(shown / 1000) - instantSeconds;
}

/** The instant a day of the calendar begins in a time zone, in whole seconds since the Unix epoch. */
export function startOfDay(day: string, timeZone: string): number {
  const asUtc = Math.round(Date.parse(`${day}T00:00:00Z`) / 1000);
  if (!Number.isFinite(asUtc)) throw new RangeError(`"${day}" is no day of the calendar.`);
  // Twice: the offset at the guess may differ from the offset at the answer.
  const guess = asUtc - offsetSeconds(timeZone, asUtc);
  return asUtc - offsetSeconds(timeZone, guess);
}

/** The span of instants the opening intervals of a version are resolved for (ADR-0029, point 2). */
export function horizonOf(
  manifest: Pick<CityVersionManifest, 'horizon' | 'timeZone'>,
): OutingWindow {
  const startAt = startOfDay(manifest.horizon.firstDay, manifest.timeZone);
  // Whole days of the calendar, not of the clock: read where the last day ends.
  const lastDay = new Date(Date.parse(`${manifest.horizon.firstDay}T00:00:00Z`));
  lastDay.setUTCDate(lastDay.getUTCDate() + manifest.horizon.days);
  const endAt = startOfDay(lastDay.toISOString().slice(0, 10), manifest.timeZone);
  return { startAt, endAt };
}

/**
 * By how many seconds the opening intervals of a version are moved for an
 * Outing in this window (ADR-0029, point 6).
 *
 * Inside the horizon nothing moves. An Outing that ends after the horizon is
 * planned on the weekly pattern: the intervals are moved forward by the
 * fewest whole weeks that bring the end of the Outing into the horizon — so
 * what is read is the last week of the horizon that the Outing fits. An
 * Outing that starts before the horizon gets the same the other way.
 *
 * A week is 604 800 seconds: a change of the city's clocks between the
 * horizon and the day of the Outing is not followed, and the public holidays
 * beyond the horizon are not known. Such a Route is re-checked on its day
 * (`RTE-12`).
 */
export function weeklyShiftSeconds(horizon: OutingWindow, window: OutingWindow): number {
  if (window.endAt > horizon.endAt) {
    return Math.ceil((window.endAt - horizon.endAt) / SECONDS_PER_WEEK) * SECONDS_PER_WEEK;
  }
  if (window.startAt < horizon.startAt) {
    return -Math.ceil((horizon.startAt - window.startAt) / SECONDS_PER_WEEK) * SECONDS_PER_WEEK;
  }
  return 0;
}

/**
 * The opening hours of a Place of a version as a planning problem states
 * them, with the intervals moved by `shiftSeconds`.
 *
 * - Intervals the version knows are a hard bound, whoever they come from —
 *   the Place or a Territory above it. All of them are given, not only those
 *   of the Outing: "start later or earlier" is found among the others
 *   (`RTE-10`). None means "closed all the while".
 * - Where the version knows no interval, the hours are unknown.
 *
 * A problem has no way to say "its own hours are unknown, and the Territory
 * around it is open from ten to eight": such a Place is given the bound, so
 * that a Route never leads into a closed Territory, and loses the warning of
 * `RTE-13`.
 */
export function requestedHours(
  place: Pick<CityVersionPlace, 'intervals'>,
  shiftSeconds: number,
): Hours {
  if (place.intervals === null) return { confidence: 'unknown' };
  if (shiftSeconds === 0) return { confidence: 'known', intervals: place.intervals };

  const intervals = [];
  for (const interval of place.intervals) {
    const opensAt = Math.max(0, interval.opensAt + shiftSeconds);
    const closesAt = interval.closesAt + shiftSeconds;
    if (opensAt < closesAt) intervals.push({ opensAt, closesAt });
  }
  return { confidence: 'known', intervals };
}

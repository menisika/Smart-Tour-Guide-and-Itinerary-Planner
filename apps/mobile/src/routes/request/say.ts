import type { Translator } from '../../i18n/LocaleProvider';
import { daysBetween, SECONDS_PER_MINUTE } from './city-clock';

/**
 * How the request screen writes a length of time, a distance and a day: the
 * words come from the catalogue, the numbers and the names of months from the
 * language itself, through `Intl`.
 */

const MINUTES_PER_HOUR = 60;
const METERS_PER_KILOMETER = 1000;

/** A length of time to the minute: "3 h", "2 h 45 min", "40 min". */
export function durationText(t: Translator['t'], seconds: number): string {
  const whole = Math.max(0, Math.round(seconds / SECONDS_PER_MINUTE));
  const hours = Math.floor(whole / MINUTES_PER_HOUR);
  const minutes = whole % MINUTES_PER_HOUR;
  if (hours === 0) return t('request.duration.minutes', { minutes });
  if (minutes === 0) return t('request.duration.hours', { hours });
  return t('request.duration.hoursMinutes', { hours, minutes });
}

/** An instant as a clock shows it: to the minute it is in. */
const toTheMinute = (epochSeconds: number) =>
  Math.floor(epochSeconds / SECONDS_PER_MINUTE) * SECONDS_PER_MINUTE;

/**
 * The time left of a budget after a walk, counted from the times the walk is
 * shown at, so that the two agree: 10:00–11:57 out of three hours leaves
 * 1 h 3 min, whatever seconds the times have.
 */
export function spareSeconds(startAt: number, finishAt: number, budgetSeconds: number): number {
  return Math.max(0, budgetSeconds - (toTheMinute(finishAt) - toTheMinute(startAt)));
}

/** A distance on foot: metres up to a kilometre, then kilometres to one decimal. */
export function distanceText({ t, locale }: Translator, meters: number): string {
  if (meters < METERS_PER_KILOMETER) {
    // To ten metres: a walking line is not known finer than that.
    return t('options.distance.m', { m: Math.round(meters / 10) * 10 });
  }
  const km = new Intl.NumberFormat(numberLocale(locale), { maximumFractionDigits: 1 }).format(
    meters / METERS_PER_KILOMETER,
  );
  return t('options.distance.km', { km });
}

/**
 * How far a Route goes on foot: the length of its walking lines; and while a
 * leg has no line yet — drawn straight until the server's arrives (ADR-0009,
 * point 5) — how long its walks take, which the times of the version give
 * exactly. A straight segment drawn on the map measures no walk, and the
 * times carry no distance.
 */
export function walkText(
  translator: Translator,
  option: {
    readonly walkMeters: number | null;
    readonly legs: readonly { readonly seconds: number }[];
  },
): string {
  if (option.walkMeters !== null) return distanceText(translator, option.walkMeters);
  return durationText(
    translator.t,
    option.legs.reduce((sum, leg) => sum + leg.seconds, 0),
  );
}

const days = new Map<string, Intl.DateTimeFormat>();

/**
 * A day as a stepper has room for it, by the calendar of the city's time
 * zone: "Today" and "Tomorrow" while `now` is known, "3 Dec" further on.
 */
export function dayText(
  { t, locale }: Translator,
  epochSeconds: number,
  timeZone: string,
  now: number | null,
): string {
  const ahead = now === null ? null : daysBetween(now, epochSeconds, timeZone);
  if (ahead === 0) return t('request.when.today');
  if (ahead === 1) return t('request.when.tomorrow');
  const key = `${locale}|${timeZone}`;
  let format = days.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(numberLocale(locale), {
      timeZone,
      day: 'numeric',
      month: 'short',
    });
    days.set(key, format);
  }
  return format.format(epochSeconds * 1000);
}

const ranges = new Map<string, Intl.DateTimeFormat>();

/**
 * The two clock times that frame an Outing, as the language writes a span of
 * time: "14:00 – 16:45", "2:00 – 4:45 PM". Written once rather than as two
 * times with a dash, so that it keeps to one line beside the name of an option.
 */
export function timeSpanText(
  locale: string,
  fromSeconds: number,
  toSeconds: number,
  timeZone: string,
): string {
  const key = `${locale}|${timeZone}`;
  let format = ranges.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(numberLocale(locale), { timeZone, timeStyle: 'short' });
    ranges.set(key, format);
  }
  const from = fromSeconds * 1000;
  const to = toSeconds * 1000;
  // An engine without spans of time — the phone's may be one — writes the two times.
  return typeof format.formatRange === 'function'
    ? format.formatRange(from, to)
    : `${format.format(from)} – ${format.format(to)}`;
}

/** The code of the language when the engine reads it as one; otherwise the engine's own. */
function numberLocale(locale: string): string | undefined {
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return undefined;
  }
}

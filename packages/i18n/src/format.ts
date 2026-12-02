/**
 * Dates and times, written as the language of the interface writes them.
 *
 * The words and the order come from the code of the language alone, through
 * the `Intl` of the JavaScript engine: a new language needs nothing here
 * (`I18N-3`).
 *
 * The time zone is always given by the caller and never taken from the
 * device: an instant is shown in the time zone of the city, which is data of
 * the city (ADR-0029, point 5).
 */

/** How much of a date is written: `long` names the month, `short` is digits. */
export type DateLength = 'long' | 'medium' | 'short';

/** An instant: a `Date`, or milliseconds since the Unix epoch. */
export type Instant = Date | number;

const formats = new Map<string, Intl.DateTimeFormat>();

function formatOf(
  language: string,
  timeZone: string,
  name: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${language}|${timeZone}|${name}`;
  let format = formats.get(key);
  if (format === undefined) {
    try {
      format = new Intl.DateTimeFormat(language, { ...options, timeZone });
    } catch (error) {
      // A code that is no language tag at all writes dates as the engine
      // does by default; an unknown time zone is the caller's mistake.
      if (!(error instanceof RangeError) || isLanguageTag(language)) throw error;
      format = new Intl.DateTimeFormat(undefined, { ...options, timeZone });
    }
    formats.set(key, format);
  }
  return format;
}

function isLanguageTag(language: string): boolean {
  try {
    Intl.getCanonicalLocales(language);
    return true;
  } catch {
    return false;
  }
}

/** The date of `instant` in `timeZone`: "2 March 2026" as `language` writes it. */
export function formatDate(
  language: string,
  instant: Instant,
  timeZone: string,
  length: DateLength = 'long',
): string {
  return formatOf(language, timeZone, `date-${length}`, { dateStyle: length }).format(instant);
}

/** The time of day of `instant` in `timeZone`, to the minute. */
export function formatTime(language: string, instant: Instant, timeZone: string): string {
  return formatOf(language, timeZone, 'time', { timeStyle: 'short' }).format(instant);
}

/** The date and the time of day of `instant` in `timeZone`. */
export function formatDateTime(
  language: string,
  instant: Instant,
  timeZone: string,
  length: DateLength = 'long',
): string {
  return formatOf(language, timeZone, `date-time-${length}`, {
    dateStyle: length,
    timeStyle: 'short',
  }).format(instant);
}

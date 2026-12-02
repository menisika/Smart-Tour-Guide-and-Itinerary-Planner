import { errorMessageKey, textOf, type Catalogue } from './catalogue.ts';
import { formatDate, formatDateTime, formatTime, type DateLength, type Instant } from './format.ts';
import type { MessageKey } from './languages/en.ts';
import type { MessageValues } from './message.ts';

/**
 * Everything a screen says, in one language of the interface. A screen takes
 * a translator from its application and never names a language itself.
 */
export interface Translator {
  /**
   * The code of the language: a BCP 47 tag, an open string. It is what the
   * page states in its `lang`.
   */
  readonly locale: string;
  /** The text of `key`, with `values` in its places and its plural forms chosen. */
  readonly t: (key: MessageKey, values?: MessageValues) => string;
  /**
   * What a person reads for an error code of the API (ADR-0025, point 5); the
   * general message for a code this version does not know.
   */
  readonly error: (code: string) => string;
  /** The date of an instant in the time zone of the city (ADR-0029, point 5). */
  readonly date: (instant: Instant, timeZone: string, length?: DateLength) => string;
  /** The time of day of an instant in the time zone of the city. */
  readonly time: (instant: Instant, timeZone: string) => string;
  readonly dateTime: (instant: Instant, timeZone: string, length?: DateLength) => string;
}

/** The translator of `catalogue` for the language `locale`. */
export function createTranslator(catalogue: Catalogue, locale: string): Translator {
  return {
    locale,
    t: (key, values) => textOf(catalogue, locale, key, values),
    error: (code) => textOf(catalogue, locale, errorMessageKey(code)),
    date: (instant, timeZone, length) => formatDate(locale, instant, timeZone, length),
    time: (instant, timeZone) => formatTime(locale, instant, timeZone),
    dateTime: (instant, timeZone, length) => formatDateTime(locale, instant, timeZone, length),
  };
}

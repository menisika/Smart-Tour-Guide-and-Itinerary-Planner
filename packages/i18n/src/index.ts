/**
 * Interface texts in Russian and English, shared by the mobile app, the public
 * web and the console.
 *
 * - The catalogue (`catalogue.ts`): every text once per language, by the code
 *   of the language, with its keys grouped by area (`languages/en.ts`).
 * - A language is texts and nothing else (`language.ts`): one text per key
 *   and its plural rule as text (`plural.ts`). Adding a language is adding
 *   such a value to the catalogue (`I18N-3`).
 * - A text may have places for values and a choice of form by a count
 *   (`message.ts`); dates and times follow the language (`format.ts`).
 * - Which language a person gets (`resolveLanguage`): their choice, then
 *   their device's or browser's, then Russian (`PRF-7`).
 * - A translator (`translator.ts`) is all of it for one language; each
 *   application hands it to its screens.
 */
import { hasLanguage, interfaceCatalogue, matchLanguage, textOf } from './catalogue.ts';
import type { MessageKey } from './languages/en.ts';
import type { MessageValues } from './message.ts';

export {
  createCatalogue,
  errorMessageKey,
  hasLanguage,
  interfaceCatalogue,
  languageChoices,
  languageCodes,
  matchLanguage,
  messageKeys,
  resolveLanguage,
  textOf,
  withLanguages,
  type Catalogue,
  type LanguageChoice,
} from './catalogue.ts';
export { formatDate, formatDateTime, formatTime, type DateLength, type Instant } from './format.ts';
export type { Language } from './language.ts';
export { messageAreas, type MessageArea, type MessageKey } from './languages/en.ts';
export {
  formatMessage,
  nestQuotes,
  shapeOf,
  type MessageShape,
  type MessageValues,
} from './message.ts';
export {
  categoriesOf,
  pluralCategories,
  pluralCategory,
  type PluralCategory,
  type PluralRules,
} from './plural.ts';
export { parseAcceptLanguage } from './preferences.ts';
export { createTranslator, type Translator } from './translator.ts';

// ── The two languages the interface is written in, by name ──────────────────
//
// Code that shows a sample in each of them — a components page, a test —
// names them through these. A screen never does: it takes a translator.

export const supportedLocales = ['ru', 'en'] as const;

/** One of the two languages the interface is written in. */
export type Locale = (typeof supportedLocales)[number];

export const defaultLocale: Locale = 'ru';

export function isLocale(value: string): value is Locale {
  return (
    (supportedLocales as readonly string[]).includes(value) &&
    hasLanguage(interfaceCatalogue, value)
  );
}

/** {@link matchLanguage} over the interface of Promenade. */
export function matchLocale(preferred: readonly string[]): Locale {
  const language = matchLanguage(interfaceCatalogue, preferred);
  return isLocale(language) ? language : defaultLocale;
}

/** {@link textOf} over the interface of Promenade. */
export function translate(locale: string, key: MessageKey, values?: MessageValues): string {
  return textOf(interfaceCatalogue, locale, key, values);
}

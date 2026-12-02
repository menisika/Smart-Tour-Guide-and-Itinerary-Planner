import type { Language } from './language.ts';
import { english, type MessageKey } from './languages/en.ts';
import { russian } from './languages/ru.ts';
import { formatMessage, type MessageValues } from './message.ts';

/**
 * The catalogue: every text of the interface, once per language, by the code
 * of the language.
 *
 * The code is an open string — a BCP 47 tag, as it is stored and sent
 * (`localeCodeSchema` of `@promenade/contracts`). Which languages exist is
 * the content of {@link Catalogue.languages} and of nothing else: a language
 * is added by adding its texts there (`I18N-3`).
 */
export interface Catalogue {
  /** The languages the interface has, in the order they are offered to a person. */
  readonly languages: Readonly<Record<string, Language>>;
  /** The language of a person who prefers none of them. Always one of `languages`. */
  readonly fallback: string;
}

export function createCatalogue(
  languages: Readonly<Record<string, Language>>,
  fallback: string,
): Catalogue {
  if (!Object.hasOwn(languages, fallback)) {
    throw new Error(`The catalogue has no texts in its fallback language, "${fallback}".`);
  }
  return { languages, fallback };
}

/** `catalogue` with more languages after its own. Nothing else is needed to add one. */
export function withLanguages(
  catalogue: Catalogue,
  languages: Readonly<Record<string, Language>>,
): Catalogue {
  return createCatalogue({ ...catalogue.languages, ...languages }, catalogue.fallback);
}

/**
 * The interface of Promenade: Russian and English, Russian for a person who
 * prefers neither.
 */
export const interfaceCatalogue: Catalogue = createCatalogue({ ru: russian, en: english }, 'ru');

export function languageCodes(catalogue: Catalogue): readonly string[] {
  return Object.keys(catalogue.languages);
}

export function hasLanguage(catalogue: Catalogue, code: string): boolean {
  return Object.hasOwn(catalogue.languages, code);
}

/** The texts of `code`, or of the fallback language when the catalogue has no such language. */
function languageOf(catalogue: Catalogue, code: string): Language {
  const language = catalogue.languages[hasLanguage(catalogue, code) ? code : catalogue.fallback];
  if (language === undefined) throw new Error('A catalogue always has its fallback language.');
  return language;
}

/**
 * The text of `key` in the language `code`, with `values` in its places and
 * its plural forms chosen. A code the catalogue does not have reads the
 * fallback language, so that a choice stored by another version of the
 * application still shows an interface.
 */
export function textOf(
  catalogue: Catalogue,
  code: string,
  key: MessageKey,
  values: MessageValues = {},
): string {
  const language = languageOf(catalogue, code);
  return formatMessage(language.messages[key], values, language.plural);
}

/** A language as a person chooses it: its code, and its name in itself. */
export interface LanguageChoice {
  readonly code: string;
  readonly name: string;
}

/** The languages of the catalogue as a list to choose from. */
export function languageChoices(catalogue: Catalogue): readonly LanguageChoice[] {
  return languageCodes(catalogue).map((code) => ({
    code,
    name: textOf(catalogue, code, 'language.name'),
  }));
}

const normalise = (tag: string) => tag.trim().replaceAll('_', '-').toLowerCase();

/**
 * The language of the catalogue that answers one tag of a device or a browser
 * (`ru-Cyrl`, `en_001`, `pl`): the tag itself, or the tag with its region and
 * script taken off, piece by piece. `null` when the catalogue has neither.
 */
function languageForTag(catalogue: Catalogue, tag: string): string | null {
  const codes = languageCodes(catalogue);
  const subtags = normalise(tag).split('-');
  if (!/^[a-z]{2,3}$/.test(subtags[0] ?? '')) return null;

  for (let length = subtags.length; length > 0; length -= 1) {
    const wanted = subtags.slice(0, length).join('-');
    const found = codes.find((code) => normalise(code) === wanted);
    if (found !== undefined) return found;
  }
  return null;
}

/**
 * The interface language for a person who prefers `preferred`, most wanted
 * first, as a device or a browser reports them. A language the interface does
 * not have falls through to the next one, and to the fallback after the last.
 */
export function matchLanguage(catalogue: Catalogue, preferred: readonly string[]): string {
  for (const tag of preferred) {
    const language = languageForTag(catalogue, tag);
    if (language !== null) return language;
  }
  return catalogue.fallback;
}

/**
 * The language of the interface (`PRF-7`): the one the person chose, while
 * the catalogue has it; otherwise the first language of their device or
 * browser that the interface has; otherwise the fallback.
 */
export function resolveLanguage(
  catalogue: Catalogue,
  person: { readonly chosen: string | null; readonly preferred: readonly string[] },
): string {
  if (person.chosen !== null) {
    const chosen = languageForTag(catalogue, person.chosen);
    if (chosen !== null) return chosen;
  }
  return matchLanguage(catalogue, person.preferred);
}

/**
 * The key of the text for an error code of the API (ADR-0025, point 5). The
 * code is an open string, as in the error envelope: a newer server may answer
 * with one this catalogue has no text for, and that one reads the general
 * message.
 */
export function errorMessageKey(code: string): MessageKey {
  const key = `error.${code}`;
  return Object.hasOwn(english.messages, key) ? (key as MessageKey) : 'error.unknown';
}

/** Every key of the catalogue, for the checks that walk all of it. */
export const messageKeys = Object.keys(english.messages) as readonly MessageKey[];

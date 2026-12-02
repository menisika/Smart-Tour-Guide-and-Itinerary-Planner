import type { Language } from '../language.ts';
import { english } from '../languages/en.ts';

/**
 * The code of the fixture. BCP 47 keeps `qaa`…`qtz` for private use: it is a
 * well-formed code of a language that names no language of the world.
 */
export const thirdLanguageCode = 'qaa';

/** How the fixture marks a text, so that a test can tell it from the two real languages. */
export const markAsThird = (text: string): string => `⟦${text}⟧`;

/**
 * A third language of the interface, as a fixture: texts and nothing else.
 *
 * It is what a translator would hand over — a text for every key and the
 * plural rule of the language as text — made here by marking the English
 * texts, so that it stays whole as keys are added. It is put into a catalogue
 * with `withLanguages` and into no list of languages anywhere: the tests that
 * use it show that this is all a new language takes (`I18N-3`).
 */
export const thirdLanguage: Language = {
  plural: { ...english.plural },
  messages: {
    ...(Object.fromEntries(
      Object.entries(english.messages).map(([key, text]) => [key, markAsThird(text)]),
    ) as Language['messages']),
    'language.name': 'Qaa',
  },
};

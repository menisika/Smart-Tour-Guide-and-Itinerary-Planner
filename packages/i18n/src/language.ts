import type { MessageKey } from './languages/en.ts';
import type { PluralRules } from './plural.ts';

/**
 * Everything a language of the interface is: texts. One text for every key of
 * the catalogue, and the rule by which a count chooses the form of a word —
 * itself written as text (`./plural.ts`).
 *
 * This is the whole of what adding a language takes (`I18N-3`): a value of
 * this type, named by its code where the catalogue is put together. No list
 * of languages is closed anywhere else, and how a date or a time is written
 * comes from the code of the language alone (`./format.ts`).
 */
export interface Language {
  readonly plural: PluralRules;
  readonly messages: Readonly<Record<MessageKey, string>>;
}

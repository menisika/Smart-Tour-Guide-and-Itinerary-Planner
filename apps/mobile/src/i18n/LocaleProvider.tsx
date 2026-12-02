import {
  createTranslator,
  interfaceCatalogue,
  languageChoices,
  type Catalogue,
  type LanguageChoice,
  type Translator,
} from '@promenade/i18n';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

export type { Translator };

interface Spoken {
  readonly translator: Translator;
  /** The languages the interface can be switched to, each under its own name. */
  readonly languages: readonly LanguageChoice[];
}

const speak = (catalogue: Catalogue, locale: string): Spoken => ({
  translator: createTranslator(catalogue, locale),
  languages: languageChoices(catalogue),
});

const LocaleContext = createContext<Spoken>(speak(interfaceCatalogue, interfaceCatalogue.fallback));

/**
 * Gives every screen below it one language of the interface. The code of the
 * language is an open string: whatever language `catalogue` has can be given
 * (`I18N-3`).
 *
 * This is the fixed half: a test, or a page that shows a sample in each
 * language, names the language itself. In the application the language comes
 * from the person, through `InterfaceLanguage`, which puts this provider
 * around the screens.
 */
export function LocaleProvider({
  locale,
  catalogue = interfaceCatalogue,
  children,
}: {
  readonly locale: string;
  readonly catalogue?: Catalogue;
  readonly children: ReactNode;
}) {
  const spoken = useMemo(() => speak(catalogue, locale), [catalogue, locale]);
  return <LocaleContext value={spoken}>{children}</LocaleContext>;
}

/**
 * A screen takes its texts from here and never names a language itself:
 * `t(key)` for a text, `error(code)` for the message of an error code of the
 * API, `date` and `time` for an instant.
 */
export function useTranslator(): Translator {
  return useContext(LocaleContext).translator;
}

/** The languages of the catalogue the screens are shown from. */
export function useOfferedLanguages(): readonly LanguageChoice[] {
  return useContext(LocaleContext).languages;
}

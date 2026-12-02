import {
  createTranslator,
  interfaceCatalogue,
  languageChoices,
  resolveLanguage,
  type Catalogue,
  type LanguageChoice,
  type Translator,
} from '@promenade/i18n';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { currentChoice, storeChoice, subscribeToChoice } from './stored-choice.ts';

interface Spoken {
  readonly translator: Translator;
  readonly languages: readonly LanguageChoice[];
}

const speak = (catalogue: Catalogue, locale: string): Spoken => ({
  translator: createTranslator(catalogue, locale),
  languages: languageChoices(catalogue),
});

const LocaleContext = createContext<Spoken>(speak(interfaceCatalogue, interfaceCatalogue.fallback));

interface Chosen {
  readonly chosen: string | null;
  readonly choose: (code: string | null) => void;
}

const ChosenContext = createContext<Chosen>({ chosen: null, choose: () => undefined });

/**
 * Gives every screen below it one language of the interface. This is the
 * fixed half, for a test or a page that shows a sample in each language; the
 * console itself stands inside {@link InterfaceLanguage}.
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

/** What the browser says its person prefers, as one text: a snapshot must compare equal. */
const preferredByBrowser = () =>
  (navigator.languages.length > 0 ? navigator.languages : [navigator.language]).join(',');

/**
 * The language of the console, as the person has it (`PRF-7`): the one they
 * chose, otherwise the first language of their browser that the interface
 * has, otherwise Russian. A new choice changes every text at once, in this
 * tab and in every other tab of the console, without a reload.
 *
 * The page states the language in its `lang` (`NFR-27`): a screen reader
 * reads it by the rules of the language named there. No server renders the
 * console, so the attribute is set here, before the browser paints.
 */
export function InterfaceLanguage({
  catalogue = interfaceCatalogue,
  children,
}: {
  readonly catalogue?: Catalogue;
  readonly children: ReactNode;
}) {
  const chosen = useSyncExternalStore(subscribeToChoice, currentChoice);
  const preferred = useSyncExternalStore(subscribeToChoice, preferredByBrowser);
  const locale = resolveLanguage(catalogue, { chosen, preferred: preferred.split(',') });

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const choice = useMemo(() => ({ chosen, choose: storeChoice }), [chosen]);

  return (
    <ChosenContext value={choice}>
      <LocaleProvider locale={locale} catalogue={catalogue}>
        {children}
      </LocaleProvider>
    </ChosenContext>
  );
}

/**
 * A screen takes its texts from here and never names a language itself:
 * `t(key)` for a text, `error(code)` for the message of an error code of the
 * API, `date` and `time` for an instant.
 */
export function useTranslator(): Translator {
  return useContext(LocaleContext).translator;
}

/** What a switch of the language needs. */
export interface InterfaceLanguageState {
  /** The code of the language the console is shown in now. */
  readonly locale: string;
  /** The code the person chose; `null` while they follow their browser. */
  readonly chosen: string | null;
  /** The languages there are, each under its own name, in the order to offer them. */
  readonly languages: readonly LanguageChoice[];
  /** Switches the console to a language at once and keeps the choice; `null` follows the browser again. */
  readonly choose: (code: string | null) => void;
}

/**
 * The switch of the language. Outside {@link InterfaceLanguage} it still
 * lists the languages and names the current one, and `choose` does nothing.
 */
export function useInterfaceLanguage(): InterfaceLanguageState {
  const { translator, languages } = useContext(LocaleContext);
  const { chosen, choose } = useContext(ChosenContext);
  return useMemo(
    () => ({ locale: translator.locale, chosen, languages, choose }),
    [translator.locale, chosen, languages, choose],
  );
}

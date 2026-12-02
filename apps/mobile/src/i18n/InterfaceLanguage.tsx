import {
  hasLanguage,
  interfaceCatalogue,
  resolveLanguage,
  type Catalogue,
  type LanguageChoice,
} from '@promenade/i18n';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';

import { deviceLanguages } from './device-languages';
import { LocaleProvider, useOfferedLanguages, useTranslator } from './LocaleProvider';
import { statePageLanguage, useStatedLanguage } from './page-language';
import { useStoredChoice } from './stored-choice';
import type { StoredChoice } from './stored-choice-type';

interface Chosen {
  readonly chosen: string | null;
  readonly choose: (code: string | null) => void;
}

const ChosenContext = createContext<Chosen>({ chosen: null, choose: () => undefined });

/**
 * The language of the interface, as the person has it (`PRF-7`): the one they
 * chose, otherwise the first language of their device or browser that the
 * interface has, otherwise Russian. Everything below is shown in it, and a
 * new choice changes all of it at once, without a restart.
 *
 * - On a phone the choice is a setting of the device, so this stands inside
 *   the provider of the device's database. Until the choice has been read
 *   nothing is shown: the interface never opens in one language to turn into
 *   another.
 * - On the public web the choice is a cookie, the server renders the page in
 *   the language it decides, and the page states it in `lang` — on the server
 *   through `app/+html.tsx`, in the browser from here after every change.
 *
 * `choice` replaces where the choice is kept — the Profile, from `S1.1-09`.
 * `catalogue` is the languages there are: one more language there is one more
 * language here.
 */
export function InterfaceLanguage({
  catalogue = interfaceCatalogue,
  choice: given,
  children,
}: {
  readonly catalogue?: Catalogue;
  readonly choice?: StoredChoice;
  readonly children: ReactNode;
}) {
  const stored = useStoredChoice();
  const choice = given ?? stored;
  const stated = useStatedLanguage();

  const locale =
    stated !== null && hasLanguage(catalogue, stated)
      ? stated
      : resolveLanguage(catalogue, { chosen: choice.chosen, preferred: deviceLanguages() });

  useEffect(() => {
    statePageLanguage(locale);
  }, [locale]);

  const chosen = useMemo(
    () => ({ chosen: choice.chosen, choose: choice.store }),
    [choice.chosen, choice.store],
  );

  if (choice.status === 'pending' && stated === null) return null;

  return (
    <ChosenContext value={chosen}>
      <LocaleProvider locale={locale} catalogue={catalogue}>
        {children}
      </LocaleProvider>
    </ChosenContext>
  );
}

/** What the screen of the settings needs to offer the language of the interface. */
export interface InterfaceLanguageState {
  /** The code of the language the interface is shown in now. */
  readonly locale: string;
  /** The code the person chose; `null` while they follow their device or browser. */
  readonly chosen: string | null;
  /** The languages there are, each under its own name, in the order to offer them. */
  readonly languages: readonly LanguageChoice[];
  /** Switches the interface to a language at once and keeps the choice; `null` follows the device again. */
  readonly choose: (code: string | null) => void;
}

/**
 * The switch of the language. Outside `InterfaceLanguage` — in a test that
 * fixes the language with `LocaleProvider` — it still lists the languages and
 * names the current one, and `choose` does nothing.
 */
export function useInterfaceLanguage(): InterfaceLanguageState {
  const { locale } = useTranslator();
  const languages = useOfferedLanguages();
  const { chosen, choose } = useContext(ChosenContext);
  return useMemo(
    () => ({ locale, chosen, languages, choose }),
    [locale, chosen, languages, choose],
  );
}

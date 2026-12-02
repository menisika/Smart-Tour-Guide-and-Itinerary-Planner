import { useContext, useSyncExternalStore } from 'react';

import { ServerLanguageContext } from './ServerLanguage';

const never = () => () => undefined;
const nothing = () => null;

/** The `lang` of the page, as a browser holds it. */
function langOfDocument(): string | null {
  if (typeof document === 'undefined') return null;
  return document.documentElement.lang === '' ? null : document.documentElement.lang;
}

/**
 * The language the server rendered this page in, for as long as it binds the
 * application: on the server, and in the browser while it takes over the
 * server's page — the first render there must say what the server said.
 * After that it is `null`, and the person's choice and browser decide.
 */
export function useStatedLanguage(): string | null {
  const onServer = useContext(ServerLanguageContext);
  return useSyncExternalStore(never, nothing, () => onServer ?? langOfDocument());
}

/**
 * Keeps the `lang` of the page in step with the language of the interface
 * (`NFR-27`): a screen reader chooses its voice and its rules by it.
 */
export function statePageLanguage(language: string): void {
  if (typeof document !== 'undefined' && document.documentElement.lang !== language) {
    document.documentElement.lang = language;
  }
}

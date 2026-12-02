import { useSyncExternalStore } from 'react';

import { chosenInCookies, cookieFor } from './cookie';
import type { StoredChoice } from './stored-choice-type';

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function chosenInBrowser(): string | null {
  return typeof document === 'undefined' ? null : chosenInCookies(document.cookie);
}

function store(code: string | null): void {
  if (typeof document === 'undefined') return;
  document.cookie = cookieFor(code, window.location.protocol === 'https:');
  for (const listener of listeners) listener();
}

/** On the server the choice has already decided the language of the page (`request-language.ts`). */
const onServer = () => null;

/**
 * The choice as the public web keeps it: a cookie, which the server reads
 * with the next request and the browser reads at once. It is never `pending`.
 */
export function useStoredChoice(): StoredChoice {
  const chosen = useSyncExternalStore(subscribe, chosenInBrowser, onServer);
  return { status: 'known', chosen, store };
}

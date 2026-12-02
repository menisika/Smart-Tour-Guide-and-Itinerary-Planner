/**
 * The choice of the language of the console, as this browser keeps it.
 *
 * The console is a page of its own on its own origin (ADR-0007, point 4): no
 * server renders it, so the choice need not travel with a request and stays
 * in the storage of the browser. Another tab of the console hears of a change
 * through the browser's `storage` event and follows it.
 */
export const LANGUAGE_STORAGE_KEY = 'promenade.console.language';

const listeners = new Set<() => void>();

function announce(): void {
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever the choice, or what the browser prefers, may have changed. */
export function subscribeToChoice(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('storage', announce);
    window.addEventListener('languagechange', announce);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('storage', announce);
      window.removeEventListener('languagechange', announce);
    }
  };
}

/** The code of the language chosen; `null` when the person follows their browser. */
export function readChoice(): string | null {
  try {
    const code = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return code === '' ? null : code;
  } catch {
    // A browser that lets a page keep nothing: the person has chosen nothing we can know.
    return null;
  }
}

/** A choice that could not be kept, held until the page is closed. */
let unkept: { readonly chosen: string | null } | null = null;

export function currentChoice(): string | null {
  return unkept === null ? readChoice() : unkept.chosen;
}

/** Keeps a new choice, or forgets it with `null`, and tells every part of the page. */
export function storeChoice(code: string | null): void {
  try {
    if (code === null) window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    else window.localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
    unkept = null;
  } catch {
    unkept = { chosen: code };
  }
  announce();
}

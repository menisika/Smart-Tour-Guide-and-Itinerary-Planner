import type { GuestKeeping } from './guest-keeping-type';

/**
 * The mark a browser carries once a Guest was made in it. It says nothing
 * about the person — the user itself is kept by Firebase — and exists so that
 * a page can tell "nobody here" without loading Firebase to ask.
 */
export const GUEST_MARK = 'promenade.guest';

const inBrowser = (): boolean => typeof window !== 'undefined';

/**
 * Keeps the Guest in a browser. The public web has no device database
 * (ADR-0007, point 1), so Firebase keeps its user in the browser's own
 * stores, where every tab of the site finds it.
 *
 * A browser that refuses to store anything carries no mark either: its Guest
 * lasts until the page is closed, and is not looked for before the next
 * remembered action.
 */
export const browserKeeping: GuestKeeping = {
  present: inBrowser,

  mayHoldPerson: () => {
    try {
      return Promise.resolve(inBrowser() && window.localStorage.getItem(GUEST_MARK) !== null);
    } catch {
      return Promise.resolve(false);
    }
  },

  persistence: (auth) => [auth.indexedDBLocalPersistence, auth.browserLocalPersistence],

  note: (holdsPerson) => {
    try {
      if (!inBrowser()) return Promise.resolve();
      if (holdsPerson) window.localStorage.setItem(GUEST_MARK, '1');
      else window.localStorage.removeItem(GUEST_MARK);
    } catch {
      // The mark only spares a page the loading of Firebase; without it nothing breaks.
    }
    return Promise.resolve();
  },
};

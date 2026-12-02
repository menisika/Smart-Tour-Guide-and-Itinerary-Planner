import { profileOf, setUpOf, type KeptProfile } from './kept-profile';
import type { ProfileKeeping, ProfileKeepingState } from './profile-keeping-type';

/** The key of the Profile in the local storage of the browser. */
export const PROFILE_STORAGE_KEY = 'promenade.profile';

function found(text: string | null): KeptProfile | null {
  if (text === null) return null;
  const kept: unknown = JSON.parse(text);
  if (typeof kept !== 'object' || kept === null) return null;
  const { setUp, profile } = kept as { readonly setUp?: unknown; readonly profile?: unknown };
  const parts: Readonly<Record<string, unknown>> =
    typeof profile === 'object' && profile !== null
      ? (profile as Readonly<Record<string, unknown>>)
      : {};
  return {
    setUp: setUpOf(setUp),
    profile: profileOf({
      interests: parts.interests,
      dealbreakers: parts.dealbreakers,
      pace: parts.pace,
      storyLanguage: parts.storyLanguage,
    }),
  };
}

/**
 * Keeps the Profile in a browser. The public web has no device database
 * (ADR-0007, point 1), so the Profile lies in the local storage, as the mark
 * of the Guest does, and every tab of the site finds it. A browser that
 * refuses to store anything fails both ways: its Profile is the neutral one
 * and what the person sets holds until the page is closed.
 */
export const browserProfileKeeping: ProfileKeeping = {
  read: () => {
    try {
      return Promise.resolve(found(window.localStorage.getItem(PROFILE_STORAGE_KEY)));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  },

  write: (kept) => {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(kept));
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  },

  watch: (changed) => {
    // The browser tells every tab but the one that wrote.
    const heard = (event: StorageEvent) => {
      if (event.key === PROFILE_STORAGE_KEY || event.key === null) changed();
    };
    window.addEventListener('storage', heard);
    return () => {
      window.removeEventListener('storage', heard);
    };
  },
};

const OPEN: ProfileKeepingState = { status: 'open', keeping: browserProfileKeeping };

/**
 * The browser's keeping is there at once. On the server that renders a page
 * nobody reads it: there is no Profile there, and the page is rendered with
 * the neutral one (`ProfileProvider`).
 */
export function useBrowserProfileKeeping(): ProfileKeepingState {
  return OPEN;
}

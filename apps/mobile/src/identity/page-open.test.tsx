// @vitest-environment jsdom
import { AUTHORIZATION_HEADER, citiesEndpoint } from '@promenade/contracts';
import { interfaceCatalogue, translate } from '@promenade/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InterfaceLanguage } from '../i18n/InterfaceLanguage';
import { renderPageOnServer } from '../i18n/testing/server-page';
import { RoutesScreen } from '../screens/RoutesScreen';
import { DeviceDatabaseProvider } from '../storage/DeviceDatabaseProvider';
// The identity as the rest of the application imports it, at the top of the file.
import { currentToken, ensureGuest, GuestInDeviceDatabase } from './index';

/** What was asked of Firebase. A module is loaded when its factory below has run. */
const firebase = vi.hoisted(() => ({
  loaded: [] as string[],
  usersMade: 0,
}));

vi.mock('firebase/app', () => {
  firebase.loaded.push('firebase/app');
  return { initializeApp: () => ({}) };
});
vi.mock('firebase/auth', () => {
  firebase.loaded.push('firebase/auth');
  const auth = {
    currentUser: null as { getIdToken: () => Promise<string> } | null,
    authStateReady: () => Promise.resolve(),
  };
  return {
    initializeAuth: () => auth,
    connectAuthEmulator: () => undefined,
    indexedDBLocalPersistence: {},
    browserLocalPersistence: {},
    signInAnonymously: () => {
      firebase.usersMade += 1;
      auth.currentUser = { getIdToken: () => Promise.resolve('the token') };
      return Promise.resolve({ user: auth.currentUser });
    },
  };
});

// The doubles are loaded inside the factories: a mock is set up before the imports above are.
vi.mock('expo-server', async () =>
  (await import('../i18n/testing/server-page')).expoServerDouble(),
);
vi.mock('expo-router/html', async () =>
  (await import('../i18n/testing/server-page')).expoRouterHtmlDouble(),
);
vi.mock('expo-router', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

/** The application as its root lays it out, around the first screen a person sees. */
const application = () => (
  <DeviceDatabaseProvider>
    <GuestInDeviceDatabase />
    <InterfaceLanguage>
      <RoutesScreen />
    </InterfaceLanguage>
  </DeviceDatabaseProvider>
);

const requests = vi.fn(() => Promise.reject(new Error('no request is expected')));

beforeEach(() => {
  vi.stubGlobal('fetch', requests);
  vi.stubEnv('EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'demo-test');
  vi.stubEnv('EXPO_PUBLIC_FIREBASE_API_KEY', 'test-key');
  vi.stubEnv('EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL', 'http://emulator.test:9099');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function expectNothingOfFirebase() {
  expect(firebase.loaded).toEqual([]);
  expect(firebase.usersMade).toBe(0);
  expect(requests).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
}

/**
 * The order of the tests is the life of one page: it is rendered, opened,
 * asks the API, and only then does its person act.
 */
describe('a Guest is made at the first remembered action and never before (ADR-0019, point 1)', () => {
  it('makes no user, loads no Firebase and asks nothing when the server renders a page', async () => {
    const page = await renderPageOnServer({}, application);

    expect(page).toContain(translate(interfaceCatalogue.fallback, 'request.duration'));
    expectNothingOfFirebase();
  });

  it('refuses to make a Guest while the server renders: nobody acts there', async () => {
    vi.stubGlobal('window', undefined);

    await expect(ensureGuest()).rejects.toMatchObject({ reason: 'not-on-device' });
    expect(await currentToken()).toBeNull();

    vi.unstubAllGlobals();
    vi.stubGlobal('fetch', requests);
    expectNothingOfFirebase();
  });

  it('makes no user, loads no Firebase and asks nothing when the browser opens a page', async () => {
    render(application());

    // The screen stands, in whichever language this browser asks for.
    expect(await screen.findByRole('main')).toBeTruthy();
    // The one thing it asks is which cities there are: public data, with no token.
    expect(firebase.loaded).toEqual([]);
    expect(firebase.usersMade).toBe(0);
    expect(window.localStorage.length).toBe(0);
    const asked = requests.mock.calls as unknown as [string, RequestInit?][];
    expect(asked.map(([address]) => address)).toEqual([citiesEndpoint.path]);
    for (const [, init] of asked) {
      expect(new Headers(init?.headers).has(AUTHORIZATION_HEADER)).toBe(false);
    }
    requests.mockClear();
  });

  it('sends a request of a page with no token, and still loads no Firebase', async () => {
    expect(await currentToken()).toBeNull();

    expectNothingOfFirebase();
  });

  it('makes the user when the person acts, once, and has its token from then on', async () => {
    expect(await ensureGuest()).toBe('the token');
    expect(await ensureGuest()).toBe('the token');

    expect(firebase.loaded.sort()).toEqual(['firebase/app', 'firebase/auth']);
    expect(firebase.usersMade).toBe(1);
    expect(await currentToken()).toBe('the token');
  });
});

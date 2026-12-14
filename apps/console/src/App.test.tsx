import {
  AUTHORIZATION_HEADER,
  CLIENT_VERSION_HEADER,
  type ConsolePlaces,
  type ErrorEnvelope,
} from '@promenade/contracts';
import { supportedLocales, translate } from '@promenade/i18n';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import manifest from '../package.json';
import { App } from './App.tsx';
import { InterfaceLanguage, LocaleProvider } from './i18n/InterfaceLanguage.tsx';
import type { IdentityClient, SignedInPerson } from './session/firebase-sdk.ts';

const refused: ErrorEnvelope = { error: { code: 'access.refused', message: 'needs a role' } };
const tooOld: ErrorEnvelope = { error: { code: 'client.update-required', message: 'too old' } };

const curator: SignedInPerson = {
  personId: 'person-1',
  name: 'Someone',
  address: 'someone@example.test',
  claimedRoles: ['curator'],
};

const emptyCity: ConsolePlaces = {
  cityId: 'city-a',
  counts: { places: 0, territories: 0, keyPlaces: 0, territoriesWithoutEntrance: 0 },
  keyPlaces: { views: 0, heritage: 0, curator: 0, removedByCurator: 0 },
  areas: [],
  kinds: [],
  matching: 0,
  places: [],
};

const city = {
  cityId: 'city-a',
  names: [{ locale: 'ru', name: 'Город А' }],
  regionId: 'region-a',
  timeZone: 'UTC',
  languages: ['ru'],
  boundary: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [2, 1],
          [2.01, 1],
          [2.01, 1.01],
          [2, 1.01],
          [2, 1],
        ],
      ],
    ],
  },
  versionId: null,
  areas: [],
};

/** An identity provider with one person, or nobody, signed in. */
function identityWith(person: SignedInPerson | null, signIn = vi.fn(() => Promise.resolve())) {
  const client: IdentityClient = {
    watch: (listener) => {
      queueMicrotask(() => {
        listener(person);
      });
      return () => undefined;
    },
    signInWithGoogle: signIn,
    signOut: vi.fn(() => Promise.resolve()),
    token: () => Promise.resolve(person === null ? null : 'token-of-the-person'),
  };
  return { identity: () => Promise.resolve(client), client };
}

/** Answers like the API: each path by the answer given, anything else as not found. */
function serve(answers: Record<string, { status: number; body: unknown }>) {
  const requests: { path: string; headers: Headers }[] = [];
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    requests.push({ path, headers: new Headers(init.headers) });
    const key = Object.keys(answers).find((one) => path.split('?')[0] === one);
    const answer =
      key === undefined
        ? { status: 404, body: { error: { code: 'request.not-found', message: '' } } }
        : answers[key];
    return Promise.resolve(Response.json(answer?.body, { status: answer?.status ?? 404 }));
  });
  return requests;
}

const served = { status: 200, body: { minimumClientVersion: {} } };

beforeEach(() => {
  window.history.replaceState(null, '', '/places');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('the console states its version and hears "update required" (ADR-0025, point 4)', () => {
  it('sends its kind and version, and the person’s token, with every request', async () => {
    const requests = serve({
      '/api/compatibility': served,
      '/api/console/me': { status: 200, body: { roles: ['curator'] } },
      '/api/cities': { status: 200, body: { cities: [city] } },
      '/api/console/cities/city-a/places': { status: 200, body: emptyCity },
    });

    render(<App identity={identityWith(curator).identity} />);
    // The list is asked for once the city is known: its answer is the empty town.
    await screen.findByText(translate('ru', 'console.places.empty.title'));

    // The navigation asks how many changes wait, once per city (S1.3-08).
    expect(requests.map((request) => request.path.split('?')[0]).sort()).toEqual([
      '/api/cities',
      '/api/compatibility',
      '/api/console/cities/city-a/changes',
      '/api/console/cities/city-a/places',
      '/api/console/me',
    ]);
    for (const request of requests) {
      expect(request.headers.get(CLIENT_VERSION_HEADER)).toBe(`console/${manifest.version}`);
    }
    const me = requests.find((request) => request.path === '/api/console/me');
    expect(me?.headers.get(AUTHORIZATION_HEADER)).toBe('Bearer token-of-the-person');
  });

  it.each(supportedLocales)('says in "%s" that it is too old, and nothing else', async (locale) => {
    serve({ '/api/compatibility': { status: 426, body: tooOld } });

    render(
      <LocaleProvider locale={locale}>
        <App identity={identityWith(curator).identity} />
      </LocaleProvider>,
    );

    expect(await screen.findByText(translate(locale, 'update.required.page'))).toBeDefined();
    expect(screen.queryByText(translate(locale, 'console.places.title'))).toBeNull();
  });
});

describe('who the console opens to (ACC-9; console-sign-in, D-05)', () => {
  it('asks a person who is not signed in to sign in with Google, and says when that did not finish', async () => {
    serve({ '/api/compatibility': served });
    const signIn = vi.fn(() => Promise.reject(new Error('closed')));
    const { client } = identityWith(null, signIn);
    let listener: ((person: SignedInPerson | null) => void) | undefined;
    client.watch = (given) => {
      listener = given;
      queueMicrotask(() => {
        given(null);
      });
      return () => undefined;
    };

    render(<App identity={() => Promise.resolve(client)} />);
    fireEvent.click(
      await screen.findByRole('button', { name: translate('ru', 'console.sign-in.google') }),
    );

    expect(signIn).toHaveBeenCalledOnce();
    expect(await screen.findByText(translate('ru', 'console.sign-in.failed'))).toBeDefined();
    expect(listener).toBeDefined();
  });

  it('shows a person with no internal role nothing of the base, and says so with the account', async () => {
    serve({ '/api/compatibility': served, '/api/console/me': { status: 403, body: refused } });

    render(<App identity={identityWith({ ...curator, claimedRoles: [] }).identity} />);

    expect(
      await screen.findByRole('heading', { name: translate('ru', 'console.refused.title') }),
    ).toBeDefined();
    expect(
      screen.getByText(translate('ru', 'console.refused.text', { account: curator.address ?? '' })),
    ).toBeDefined();
    expect(screen.queryByText(translate('ru', 'console.places.title'))).toBeNull();
    expect(
      screen.getByRole('button', { name: translate('ru', 'console.me.sign-out') }),
    ).toBeDefined();
  });

  it('refuses a person with another role at the section, which the API refused and logged', async () => {
    serve({
      '/api/compatibility': served,
      '/api/console/me': { status: 200, body: { roles: ['moderator'] } },
      '/api/cities': { status: 200, body: { cities: [city] } },
      '/api/console/cities/city-a/places': { status: 403, body: refused },
    });

    render(<App identity={identityWith({ ...curator, claimedRoles: ['moderator'] }).identity} />);

    expect(
      await screen.findByRole('heading', { name: translate('ru', 'console.wrong-role.title') }),
    ).toBeDefined();
    expect(
      screen.getByRole('navigation', { name: translate('ru', 'console.nav.name') }),
    ).toBeDefined();
  });

  it('says when the API cannot be reached, and asks again', async () => {
    let up = false;
    vi.stubGlobal('fetch', (path: string) => {
      if (path === '/api/compatibility')
        return Promise.resolve(Response.json({ minimumClientVersion: {} }));
      if (!up) return Promise.reject(new TypeError('Failed to fetch'));
      if (path === '/api/console/me') return Promise.resolve(Response.json({ roles: ['curator'] }));
      if (path === '/api/cities') return Promise.resolve(Response.json({ cities: [city] }));
      return Promise.resolve(Response.json(emptyCity));
    });

    render(<App identity={identityWith(curator).identity} />);
    const again = await screen.findByRole('button', { name: translate('ru', 'console.try-again') });
    expect(screen.getByText(translate('ru', 'console.unreachable.title'))).toBeDefined();
    up = true;
    fireEvent.click(again);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: translate('ru', 'console.places.title'),
      }),
    ).toBeDefined();
  });
});

describe('the language of the console', () => {
  it('switches at once from the person’s menu, and is stated in the `lang` of the page', async () => {
    serve({
      '/api/compatibility': served,
      '/api/console/me': { status: 200, body: { roles: ['curator'] } },
      '/api/cities': { status: 200, body: { cities: [city] } },
      '/api/console/cities/city-a/places': { status: 200, body: emptyCity },
    });
    window.localStorage.setItem('promenade.console.language', 'ru');
    render(
      <InterfaceLanguage>
        <App identity={identityWith(curator).identity} />
      </InterfaceLanguage>,
    );
    await screen.findByRole('heading', { level: 1, name: translate('ru', 'console.places.title') });

    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(translate('ru', 'console.me.menu')) }),
    );
    fireEvent.click(screen.getByRole('radio', { name: translate('en', 'language.name') }));

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      translate('en', 'console.places.title'),
    );
    expect(document.documentElement.lang).toBe('en');
  });
});

// @vitest-environment jsdom
import { translate } from '@promenade/i18n';
import { act, fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RoutesScreen } from '../screens/RoutesScreen';
import { cookieFor } from './cookie';
import { InterfaceLanguage, useInterfaceLanguage } from './InterfaceLanguage';
import { renderPageOnServer } from './testing/server-page';

// The doubles are loaded inside the factories: a mock is set up before the imports above are.
vi.mock('expo-server', async () => (await import('./testing/server-page')).expoServerDouble());
vi.mock('expo-router/html', async () =>
  (await import('./testing/server-page')).expoRouterHtmlDouble(),
);
vi.mock('expo-router', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

function Switch() {
  const { languages, choose } = useInterfaceLanguage();
  return languages.map(({ code, name }) => (
    <button
      key={code}
      onClick={() => {
        choose(code);
      }}
    >
      {name}
    </button>
  ));
}

const application = () => (
  <InterfaceLanguage>
    <Switch />
    <RoutesScreen />
  </InterfaceLanguage>
);

/** The headers this browser would send with its next request for a page. */
const nextRequest = () => ({
  cookie: document.cookie,
  'accept-language': navigator.languages.join(', '),
});

let root: Root | null = null;
const complaints: unknown[] = [];

/** Puts a page of the server into the browser and lets the application take it over. */
async function open(page: string) {
  const served = new DOMParser().parseFromString(page, 'text/html');
  document.documentElement.lang = served.documentElement.lang;
  document.body.innerHTML = served.body.innerHTML;
  const container = document.getElementById('root');
  if (!container) throw new Error('The page of the server has no element for the application.');

  await act(async () => {
    root = hydrateRoot(container, application(), {
      onRecoverableError: (error) => complaints.push(error),
    });
    await Promise.resolve();
  });
}

beforeEach(() => {
  document.cookie = cookieFor(null, false);
  complaints.length = 0;
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => complaints.push(args));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('the page after the language is switched (NFR-27)', () => {
  it('states the new language in `lang` at once, and so does the next page of the server', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ru']);

    await open(await renderPageOnServer(nextRequest(), application));
    expect(document.documentElement.lang).toBe('ru');
    expect(screen.getByText(translate('ru', 'request.duration'))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    // In the page that is open: no reload, no restart.
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByText(translate('en', 'request.duration'))).toBeTruthy();

    // And in the page the server renders for the next request of this browser.
    const next = await renderPageOnServer(nextRequest(), application);
    expect(next).toMatch(/<html\b[^>]*\blang="en"/);
    expect(next).toContain(translate('en', 'request.duration'));
    expect(next).not.toContain(translate('ru', 'request.duration'));
    expect(complaints).toEqual([]);
  });

  it('takes the page over in the language the server wrote it in, without a mismatch', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-001', 'ru']);

    await open(await renderPageOnServer(nextRequest(), application));

    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByText(translate('en', 'request.duration'))).toBeTruthy();
    expect(complaints).toEqual([]);
  });

  it('corrects a page that was written with no request behind it', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);

    await open(await renderPageOnServer(null, application));

    // Taken over as written — in the fallback language — and then put right.
    expect(complaints).toEqual([]);
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByText(translate('en', 'request.duration'))).toBeTruthy();
  });
});

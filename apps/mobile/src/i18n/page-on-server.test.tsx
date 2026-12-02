// @vitest-environment jsdom
import { interfaceCatalogue, languageCodes, translate } from '@promenade/i18n';
import { useServerDocumentContext } from 'expo-router/html';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RoutesScreen } from '../screens/RoutesScreen';
import { LANGUAGE_COOKIE } from './cookie';
import { InterfaceLanguage } from './InterfaceLanguage';
import { languageOfRequest } from './request-language';
import { renderPageOnServer, serverRequest } from './testing/server-page';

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

const application = () => (
  <InterfaceLanguage>
    <RoutesScreen />
  </InterfaceLanguage>
);

/** The `lang` attributes of the `<html>` of a page: there must be exactly one. */
const langOf = (page: string) =>
  [...(/<html\b[^>]*>/.exec(page)?.[0].matchAll(/\blang="([^"]*)"/g) ?? [])].map(
    (match) => match[1],
  );

const languages = languageCodes(interfaceCatalogue);
const other = (language: string) => languages.find((code) => code !== language) ?? language;

describe('a page rendered by the server states its language in `lang` (NFR-27)', () => {
  it.each(languages)(
    'is written in "%s" and says so, for a person who chose it',
    async (language) => {
      const page = await renderPageOnServer(
        { cookie: `${LANGUAGE_COOKIE}=${language}`, 'accept-language': other(language) },
        application,
      );

      expect(langOf(page)).toEqual([language]);
      expect(page).toContain(translate(language, 'request.duration'));
      expect(page).not.toContain(translate(other(language), 'request.duration'));
    },
  );

  it.each(languages)(
    'is written in "%s" and says so, for a browser that asks for it',
    async (language) => {
      const page = await renderPageOnServer(
        { 'accept-language': `xx, ${language}-001;q=0.9, ${other(language)};q=0.8` },
        application,
      );

      expect(langOf(page)).toEqual([language]);
      expect(page).toContain(translate(language, 'request.duration'));
    },
  );

  it('is written in Russian for a robot, which sends neither a choice nor a language', async () => {
    const page = await renderPageOnServer({}, application);

    expect(langOf(page)).toEqual(['ru']);
    expect(page).toContain(translate('ru', 'request.duration'));
  });

  it('is written in Russian when it is rendered with no request behind it', async () => {
    const page = await renderPageOnServer(null, application);

    expect(langOf(page)).toEqual(['ru']);
    expect(page).toContain(translate('ru', 'request.duration'));
    expect(serverRequest.answered.has('vary')).toBe(false);
  });

  it('tells a cache that the page depends on the headers that chose its language', async () => {
    await renderPageOnServer({ 'accept-language': 'en' }, application);

    expect(serverRequest.answered.get('vary')).toBe('Accept-Language, Cookie');
  });

  it('keeps what the router adds to the document, and its own word on `lang`', async () => {
    vi.mocked(useServerDocumentContext).mockReturnValueOnce({
      htmlAttributes: { lang: 'xx', dir: 'ltr' },
      bodyAttributes: { className: 'from-the-router' },
      headNodes: <title>from the router</title>,
    });

    const page = await renderPageOnServer({ 'accept-language': 'en' }, application);

    expect(langOf(page)).toEqual(['en']);
    expect(page).toContain('dir="ltr"');
    expect(page).toContain('class="from-the-router"');
    expect(page).toContain('<title>from the router</title>');
    expect(page).toContain('<meta charSet="utf-8"/>');
  });
});

describe('languageOfRequest', () => {
  it('gives what is written before the page — its title, its preview — the same language', () => {
    const headers = new Headers({ cookie: `${LANGUAGE_COOKIE}=en`, 'accept-language': 'ru' });

    expect(languageOfRequest(headers)).toBe('en');
    expect(languageOfRequest(new Headers({ 'accept-language': 'en-001' }))).toBe('en');
    expect(languageOfRequest(new Headers())).toBe('ru');
  });

  it('passes over a cookie that names a language the interface does not have', () => {
    const headers = new Headers({ cookie: `${LANGUAGE_COOKIE}=xx`, 'accept-language': 'en' });

    expect(languageOfRequest(headers)).toBe('en');
  });
});

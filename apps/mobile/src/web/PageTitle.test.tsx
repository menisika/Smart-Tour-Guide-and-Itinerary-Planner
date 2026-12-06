// @vitest-environment jsdom
import { translate, type Locale, type MessageKey } from '@promenade/i18n';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, type EffectCallback } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SetUpRoute, { generateMetadata } from '../app/setup';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { ProfileProvider } from '../profile';
import { PageTitle } from './PageTitle';

/** What the address of the page in front asks: `?edit=` opens a page of the set-up from the Profile. */
const route = vi.hoisted((): { params: Record<string, string> } => ({ params: {} }));

// The page in front is the one rendered: focus is what a navigator adds.
vi.mock('expo-router', () => ({
  useFocusEffect: (effect: EffectCallback) => {
    useEffect(effect, [effect]);
  },
  useLocalSearchParams: () => route.params,
  router: { replace: () => undefined, back: () => undefined, canGoBack: () => false },
}));

afterEach(() => {
  cleanup();
  document.title = '';
  route.params = {};
  window.localStorage.clear();
});

describe('the title of the browser tab', () => {
  it('names the page and the application, in the language of the interface, and follows it', () => {
    document.title = 'what the server wrote';
    const { rerender } = render(
      <LocaleProvider locale="en">
        <PageTitle titleKey="profile.title" />
      </LocaleProvider>,
    );
    expect(document.title).toBe(
      `${translate('en', 'profile.title')} — ${translate('en', 'app.name')}`,
    );

    rerender(
      <LocaleProvider locale="ru">
        <PageTitle titleKey="profile.title" />
      </LocaleProvider>,
    );
    expect(document.title).toBe(
      `${translate('ru', 'profile.title')} — ${translate('ru', 'app.name')}`,
    );
  });

  it('is the name of the application alone on the first page', () => {
    render(
      <LocaleProvider locale="ru">
        <PageTitle />
      </LocaleProvider>,
    );
    expect(document.title).toBe(translate('ru', 'app.name'));
  });
});

describe('the title of the set-up', () => {
  const titled = (locale: Locale, key: MessageKey) =>
    `${translate(locale, key)} — ${translate(locale, 'app.name')}`;

  const open = async (locale: Locale) => {
    render(
      <LocaleProvider locale={locale}>
        <ProfileProvider>
          <SetUpRoute />
        </ProfileProvider>
      </LocaleProvider>,
    );
    await screen.findByRole('heading', { level: 1 });
  };

  it('follows the page of the set-up in front, there and back', async () => {
    await open('en');
    expect(document.title).toBe(titled('en', 'setup.welcome.title'));

    fireEvent.click(screen.getByRole('button', { name: translate('en', 'setup.welcome.start') }));
    expect(document.title).toBe(titled('en', 'setup.interests.title'));
    fireEvent.click(screen.getByRole('button', { name: translate('en', 'setup.next') }));
    expect(document.title).toBe(titled('en', 'setup.limits.title'));
    fireEvent.click(screen.getByRole('button', { name: translate('en', 'setup.back') }));
    expect(document.title).toBe(titled('en', 'setup.interests.title'));
  });

  it('names a page opened from the Profile by its own heading, in the tab and on the server', async () => {
    route.params = { edit: 'interests' };
    await open('ru');
    expect(document.title).toBe(titled('ru', 'setup.interests.title'));

    const served = async (address: string) => {
      const request = new Request(address, { headers: { 'accept-language': 'en' } });
      const metadata = await generateMetadata(
        request as unknown as Parameters<typeof generateMetadata>[0],
        {},
      );
      return metadata?.title;
    };
    expect(await served('https://example.test/setup?edit=interests')).toBe(
      titled('en', 'setup.interests.title'),
    );
    expect(await served('https://example.test/setup?edit=limits')).toBe(
      titled('en', 'setup.limits.title'),
    );
    expect(await served('https://example.test/setup')).toBe(titled('en', 'setup.welcome.title'));
    expect(await served('https://example.test/setup?edit=anything')).toBe(
      titled('en', 'setup.welcome.title'),
    );
  });
});

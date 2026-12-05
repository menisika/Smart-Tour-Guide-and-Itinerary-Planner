// @vitest-environment jsdom
import { translate } from '@promenade/i18n';
import { cleanup, render } from '@testing-library/react';
import { useEffect, type EffectCallback } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { PageTitle } from './PageTitle';

// The page in front is the one rendered: focus is what a navigator adds.
vi.mock('expo-router', () => ({
  useFocusEffect: (effect: EffectCallback) => {
    useEffect(effect, [effect]);
  },
}));

afterEach(() => {
  cleanup();
  document.title = '';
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

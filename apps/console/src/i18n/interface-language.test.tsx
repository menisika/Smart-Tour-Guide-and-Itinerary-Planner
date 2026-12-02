import { errorCodes } from '@promenade/contracts';
import {
  interfaceCatalogue,
  languageCodes,
  textOf,
  translate,
  withLanguages,
} from '@promenade/i18n';
import { markAsThird, thirdLanguage, thirdLanguageCode } from '@promenade/i18n/testing';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  InterfaceLanguage,
  LocaleProvider,
  useInterfaceLanguage,
  useTranslator,
} from './InterfaceLanguage.tsx';
import { LANGUAGE_STORAGE_KEY, storeChoice } from './stored-choice.ts';

function browserPrefers(...languages: string[]) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
}

beforeEach(() => {
  window.localStorage.clear();
  storeChoice(null);
  document.documentElement.lang = 'ru';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A screen with something of its own to lose: a reload would bring the count back to zero. */
function Screen() {
  const { locale, chosen, languages, choose } = useInterfaceLanguage();
  const { t } = useTranslator();
  const [presses, setPresses] = useState(0);

  return (
    <main>
      <h1>{t('console.title')}</h1>
      <output aria-label="language">{locale}</output>
      <output aria-label="chosen">{chosen ?? 'none'}</output>
      <output aria-label="presses">{presses}</output>
      {languages.map(({ code, name }) => (
        <button
          key={code}
          onClick={() => {
            setPresses((count) => count + 1);
            choose(code);
          }}
        >
          {name}
        </button>
      ))}
      <button
        onClick={() => {
          choose(null);
        }}
      >
        {t('settings.language.device')}
      </button>
    </main>
  );
}

const shown = (label: string) => screen.getByLabelText(label).textContent;
const title = () => screen.getByRole('heading', { level: 1 }).textContent;

describe('whose word decides the language of the console (PRF-7)', () => {
  it('follows the browser of a person who has chosen nothing', () => {
    browserPrefers('en-001', 'ru');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('en');
    expect(shown('chosen')).toBe('none');
    expect(title()).toBe(translate('en', 'console.title'));
  });

  it('falls back to Russian when the browser speaks a language the interface lacks', () => {
    browserPrefers('pl');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('ru');
  });

  it('takes the choice of the person before the language of the browser', () => {
    browserPrefers('ru');
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('en');
    expect(shown('chosen')).toBe('en');
  });
});

describe('switching the language of the console', () => {
  it('changes every text at once, without a reload, and keeps the choice', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );
    expect(title()).toBe(translate('ru', 'console.title'));

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(title()).toBe(translate('en', 'console.title'));
    expect(shown('presses')).toBe('1');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
  });

  it('states the language in the `lang` of the page, at the start and after a switch (NFR-27)', () => {
    browserPrefers('en');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );
    // The page as it is served says `ru`; the console is in English.
    expect(document.documentElement.lang).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: 'Русский' }));
    expect(document.documentElement.lang).toBe('ru');

    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.lang).toBe('en');
  });

  it('follows a switch made in another tab of the console', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );

    act(() => {
      // What the browser does in this tab when another one writes the choice.
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
      window.dispatchEvent(new StorageEvent('storage', { key: LANGUAGE_STORAGE_KEY }));
    });

    expect(title()).toBe(translate('en', 'console.title'));
    expect(document.documentElement.lang).toBe('en');
  });

  it('follows the browser again when the choice is given up', () => {
    browserPrefers('en');
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ru');
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );
    expect(shown('language')).toBe('ru');

    fireEvent.click(
      screen.getByRole('button', { name: translate('ru', 'settings.language.device') }),
    );

    expect(shown('language')).toBe('en');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
  });

  it('still switches in a browser that lets a page keep nothing', () => {
    browserPrefers('ru');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    render(
      <InterfaceLanguage>
        <Screen />
      </InterfaceLanguage>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(title()).toBe(translate('en', 'console.title'));
  });
});

describe('a third language is added by its texts alone (I18N-3)', () => {
  const catalogue = withLanguages(interfaceCatalogue, { [thirdLanguageCode]: thirdLanguage });

  it('is offered in the switch, and the console loads it', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage catalogue={catalogue}>
        <Screen />
      </InterfaceLanguage>,
    );
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Русский',
      'English',
      'Qaa',
      translate('ru', 'settings.language.device'),
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Qaa' }));

    expect(title()).toBe(markAsThird(translate('en', 'console.title')));
    expect(document.documentElement.lang).toBe(thirdLanguageCode);
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe(thirdLanguageCode);
  });
});

describe('every error code of the API has its message in every language (ADR-0025, point 5)', () => {
  function Failure({ code }: { readonly code: string }) {
    const { error } = useTranslator();
    return <p role="alert">{error(code)}</p>;
  }

  describe.each(languageCodes(interfaceCatalogue))('in "%s"', (language) => {
    const general = textOf(interfaceCatalogue, language, 'error.unknown');

    it.each(errorCodes)('shows the message of %s', (code) => {
      render(
        <LocaleProvider locale={language}>
          <Failure code={code} />
        </LocaleProvider>,
      );

      const message = screen.getByRole('alert').textContent;
      expect(message).toBe(textOf(interfaceCatalogue, language, `error.${code}`));
      expect(message).not.toBe('');
      expect(message).not.toBe(general);
    });

    it('shows the general message for a code this version has never heard of', () => {
      render(
        <LocaleProvider locale={language}>
          <Failure code="tomorrow.something-new" />
        </LocaleProvider>,
      );

      expect(screen.getByRole('alert').textContent).toBe(general);
    });
  });

  it('changes the message shown when the language is switched', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage>
        <Screen />
        <Failure code="access.refused" />
      </InterfaceLanguage>,
    );
    expect(screen.getByRole('alert').textContent).toBe(translate('ru', 'error.access.refused'));

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(screen.getByRole('alert').textContent).toBe(translate('en', 'error.access.refused'));
  });
});

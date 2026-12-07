// @vitest-environment jsdom
import { errorCodes } from '@promenade/contracts';
import {
  interfaceCatalogue,
  languageCodes,
  textOf,
  translate,
  withLanguages,
} from '@promenade/i18n';
import { markAsThird, thirdLanguage, thirdLanguageCode } from '@promenade/i18n/testing';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RoutesScreen } from '../screens/RoutesScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import type { DeviceDatabaseState } from '../storage/device-database';
import { readDeviceSetting, writeDeviceSetting } from '../storage/device-settings';
import { DeviceDatabaseContext } from '../storage/DeviceDatabaseContext';
import { migrate } from '../storage/migrate';
import { openNodeDatabase } from '../storage/testing/node-sqlite';
import { chosenInCookies, cookieFor, LANGUAGE_COOKIE } from './cookie';
import { orderDeviceLanguages } from './device-language-order';
import { InterfaceLanguage, useInterfaceLanguage } from './InterfaceLanguage';
import { LocaleProvider, useTranslator } from './LocaleProvider';
// The phone's half, by its own name: the tests resolve a bare name to the web's.
import {
  INTERFACE_LANGUAGE_SETTING,
  useStoredChoice as useChoiceOnDevice,
} from './stored-choice.ts';

vi.mock('expo-router', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** What the browser says its person prefers. */
function browserPrefers(...languages: string[]) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
}

function forgetChoice() {
  document.cookie = cookieFor(null, false);
}

beforeEach(() => {
  forgetChoice();
  document.documentElement.lang = '';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A screen with something of its own to lose: a restart would bring the count back to zero. */
function Switch() {
  const { locale, chosen, languages, choose } = useInterfaceLanguage();
  const { t } = useTranslator();
  const [presses, setPresses] = useState(0);

  return (
    <div>
      <output aria-label="title">{t('settings.title')}</output>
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
    </div>
  );
}

const shown = (label: string) => screen.getByLabelText(label).textContent;
const title = () => shown('title');

describe('whose word decides the language of the interface (PRF-7)', () => {
  it('follows the browser of a person who has chosen nothing', () => {
    browserPrefers('en-001', 'ru');
    render(
      <InterfaceLanguage>
        <Switch />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('en');
    expect(shown('chosen')).toBe('none');
    expect(title()).toBe(translate('en', 'settings.title'));
  });

  it('falls back to Russian when the browser speaks a language the interface lacks', () => {
    browserPrefers('pl');
    render(
      <InterfaceLanguage>
        <Switch />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('ru');
    expect(title()).toBe(translate('ru', 'settings.title'));
  });

  it('takes the choice of the person before the language of the browser', () => {
    browserPrefers('ru');
    document.cookie = cookieFor('en', false);
    render(
      <InterfaceLanguage>
        <Switch />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('en');
    expect(shown('chosen')).toBe('en');
  });
});

describe('switching the language', () => {
  it('changes every text at once, without a restart, and keeps the choice', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage>
        <Switch />
        <RoutesScreen />
      </InterfaceLanguage>,
    );
    expect(title()).toBe(translate('ru', 'settings.title'));
    expect(screen.getByText(translate('ru', 'request.duration'))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(title()).toBe(translate('en', 'settings.title'));
    expect(screen.getByText(translate('en', 'request.duration'))).toBeTruthy();
    expect(screen.queryByText(translate('ru', 'request.duration'))).toBeNull();
    // What the screen held is still there: nothing was started again.
    expect(shown('presses')).toBe('1');
    expect(chosenInCookies(document.cookie)).toBe('en');
  });

  it('states the new language in the `lang` of the page (NFR-27)', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage>
        <Switch />
      </InterfaceLanguage>,
    );
    expect(document.documentElement.lang).toBe('ru');

    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.lang).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: 'Русский' }));
    expect(document.documentElement.lang).toBe('ru');
  });

  it('follows the browser again when the choice is given up', () => {
    browserPrefers('en');
    document.cookie = cookieFor('ru', false);
    render(
      <InterfaceLanguage>
        <Switch />
      </InterfaceLanguage>,
    );
    expect(shown('language')).toBe('ru');

    fireEvent.click(
      screen.getByRole('button', { name: translate('ru', 'settings.language.device') }),
    );

    expect(shown('language')).toBe('en');
    expect(shown('chosen')).toBe('none');
    expect(document.cookie).not.toContain(LANGUAGE_COOKIE);
  });

  it('reaches every part of the page that follows the language, however far apart', () => {
    browserPrefers('ru');
    render(
      <>
        <InterfaceLanguage>
          <Switch />
        </InterfaceLanguage>
        <InterfaceLanguage>
          <RoutesScreen />
        </InterfaceLanguage>
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(screen.getByText(translate('en', 'request.duration'))).toBeTruthy();
  });
});

describe('a third language is added by its texts alone (I18N-3)', () => {
  const catalogue = withLanguages(interfaceCatalogue, { [thirdLanguageCode]: thirdLanguage });

  it('is offered in the switch, and the application loads it: screens, `lang`, the stored choice', () => {
    browserPrefers('ru');
    render(
      <InterfaceLanguage catalogue={catalogue}>
        <Switch />
        <RoutesScreen />
        <SettingsScreen />
      </InterfaceLanguage>,
    );
    // The buttons of the switch and of the settings; the Routes screen has its own.
    const ownButtons = screen.getByRole('main', { name: translate('ru', 'shell.plan.title') });
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => !ownButtons.contains(button))
        .map((button) => button.textContent),
    ).toEqual(['Русский', 'English', 'Qaa', translate('ru', 'settings.language.device')]);

    fireEvent.click(screen.getByRole('button', { name: 'Qaa' }));

    expect(shown('language')).toBe(thirdLanguageCode);
    expect(document.documentElement.lang).toBe(thirdLanguageCode);
    expect(chosenInCookies(document.cookie)).toBe(thirdLanguageCode);
    // The screens of the shell, as they are, speak it.
    const routes = screen.getByRole('main', {
      name: markAsThird(translate('en', 'shell.plan.title')),
    });
    expect(within(routes).getByText(markAsThird(translate('en', 'request.duration')))).toBeTruthy();
    const settings = screen.getByRole('main', { name: markAsThird('Settings') });
    expect(
      within(settings).getByText(markAsThird(translate('en', 'settings.deviceData.absent'))),
    ).toBeTruthy();
  });

  it('is the language of a person whose browser asks for it', () => {
    browserPrefers(`${thirdLanguageCode}-Latn`, 'en');
    render(
      <InterfaceLanguage catalogue={catalogue}>
        <Switch />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe(thirdLanguageCode);
    expect(title()).toBe(markAsThird('Settings'));
  });

  it('is not there until its texts are', () => {
    browserPrefers(thirdLanguageCode, 'en');
    document.cookie = cookieFor(thirdLanguageCode, false);
    render(
      <InterfaceLanguage>
        <Switch />
      </InterfaceLanguage>,
    );

    expect(shown('language')).toBe('en');
  });
});

describe('every error code of the API has its message in every language (ADR-0025, point 5)', () => {
  function Failure({ code }: { readonly code: string }) {
    const { error } = useTranslator();
    return <p role="alert">{error(code)}</p>;
  }

  const catalogue = withLanguages(interfaceCatalogue, { [thirdLanguageCode]: thirdLanguage });

  describe.each(languageCodes(catalogue))('in "%s"', (language) => {
    const general = textOf(catalogue, language, 'error.unknown');

    it.each(errorCodes)('shows the message of %s', (code) => {
      render(
        <LocaleProvider locale={language} catalogue={catalogue}>
          <Failure code={code} />
        </LocaleProvider>,
      );

      const message = screen.getByRole('alert').textContent;
      expect(message).not.toBe('');
      expect(message).not.toBe(general);
      for (const other of languageCodes(catalogue)) {
        if (other === language) continue;
        expect(message, `${code} reads the same in "${other}"`).not.toBe(
          createMessage(catalogue, other, code),
        );
      }
    });

    it('shows the general message for a code this version has never heard of', () => {
      render(
        <LocaleProvider locale={language} catalogue={catalogue}>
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
        <Switch />
        <Failure code="planning.outside-any-city" />
      </InterfaceLanguage>,
    );
    expect(screen.getByRole('alert').textContent).toBe(
      translate('ru', 'error.planning.outside-any-city'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(screen.getByRole('alert').textContent).toBe(
      translate('en', 'error.planning.outside-any-city'),
    );
  });
});

function createMessage(
  catalogue: Parameters<typeof textOf>[0],
  language: string,
  code: (typeof errorCodes)[number],
): string {
  return textOf(catalogue, language, `error.${code}`);
}

describe('on a phone the choice is a setting of the device', () => {
  function OnDevice({ children }: { readonly children: ReactNode }) {
    return <InterfaceLanguage choice={useChoiceOnDevice()}>{children}</InterfaceLanguage>;
  }

  async function deviceDatabase() {
    const database = openNodeDatabase();
    await migrate(database);
    return database;
  }

  const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

  it('shows nothing until the choice has been read, then the language chosen', async () => {
    browserPrefers('ru');
    const database = await deviceDatabase();
    await writeDeviceSetting(database, INTERFACE_LANGUAGE_SETTING, 'en');
    const opening: DeviceDatabaseState = { status: 'opening' };
    const ready: DeviceDatabaseState = { status: 'ready', database, schemaVersion: 1 };

    const { rerender } = render(
      <DeviceDatabaseContext value={opening}>
        <OnDevice>
          <Switch />
        </OnDevice>
      </DeviceDatabaseContext>,
    );
    expect(screen.queryByLabelText('title')).toBeNull();

    rerender(
      <DeviceDatabaseContext value={ready}>
        <OnDevice>
          <Switch />
        </OnDevice>
      </DeviceDatabaseContext>,
    );
    // Open, and not read yet: still nothing in a language that may be the wrong one.
    expect(screen.queryByLabelText('title')).toBeNull();
    await settle();

    expect(title()).toBe(translate('en', 'settings.title'));
    expect(shown('chosen')).toBe('en');
  });

  it('writes a new choice to the device, and removes one that is given up', async () => {
    browserPrefers('ru');
    const database = await deviceDatabase();
    render(
      <DeviceDatabaseContext value={{ status: 'ready', database, schemaVersion: 1 }}>
        <OnDevice>
          <Switch />
        </OnDevice>
      </DeviceDatabaseContext>,
    );
    await settle();
    expect(shown('language')).toBe('ru');

    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(title()).toBe(translate('en', 'settings.title'));
    await settle();
    expect(await readDeviceSetting(database, INTERFACE_LANGUAGE_SETTING)).toBe('en');

    fireEvent.click(
      screen.getByRole('button', { name: translate('en', 'settings.language.device') }),
    );
    await settle();
    expect(await readDeviceSetting(database, INTERFACE_LANGUAGE_SETTING)).toBeNull();
    expect(shown('language')).toBe('ru');
  });

  it('follows the device when its data did not open, and still lets the person switch', async () => {
    browserPrefers('en');
    render(
      <DeviceDatabaseContext value={{ status: 'failed', error: new Error('disk full') }}>
        <OnDevice>
          <Switch />
        </OnDevice>
      </DeviceDatabaseContext>,
    );
    await settle();
    expect(shown('language')).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: 'Русский' }));

    expect(title()).toBe(translate('ru', 'settings.title'));
  });
});

describe('the languages of a phone', () => {
  it('puts the list of the person first, then the locale of the system, then the engine', () => {
    expect(
      orderDeviceLanguages({
        preferred: ['en-001', 'ru'],
        localeIdentifier: 'ru_Cyrl',
        engineLocale: 'en-001',
      }),
    ).toEqual(['en-001', 'ru', 'ru_Cyrl']);
  });

  it('passes over what a native module gave that is no text', () => {
    expect(
      orderDeviceLanguages({ preferred: 'ru', localeIdentifier: undefined, engineLocale: 7 }),
    ).toEqual([]);
    expect(orderDeviceLanguages({ preferred: [null, '', 'en'] })).toEqual(['en']);
  });
});

describe('the cookie of the choice', () => {
  it('is read among the other cookies of a request', () => {
    expect(chosenInCookies(`a=1; ${LANGUAGE_COOKIE}=en; b=2`)).toBe('en');
    expect(chosenInCookies(`${LANGUAGE_COOKIE}x=en`)).toBeNull();
    expect(chosenInCookies(`${LANGUAGE_COOKIE}=`)).toBeNull();
    expect(chosenInCookies(`${LANGUAGE_COOKIE}=%E0%A4%A`)).toBeNull();
    expect(chosenInCookies(null)).toBeNull();
  });

  it('is kept for the whole site, and sent over a secure connection only when the page is', () => {
    expect(cookieFor('en', false)).toBe(
      `${LANGUAGE_COOKIE}=en; Max-Age=31536000; Path=/; SameSite=Lax`,
    );
    expect(cookieFor('en', true)).toContain('; Secure');
    expect(cookieFor(null, false)).toContain('Max-Age=0');
  });
});

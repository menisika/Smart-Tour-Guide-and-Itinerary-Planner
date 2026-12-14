import { describe, expect, it } from 'vitest';

import {
  createCatalogue,
  createTranslator,
  defaultLocale,
  errorMessageKey,
  hasLanguage,
  interfaceCatalogue,
  isLocale,
  languageChoices,
  languageCodes,
  matchLanguage,
  matchLocale,
  messageAreas,
  messageKeys,
  resolveLanguage,
  supportedLocales,
  textOf,
  translate,
  withLanguages,
  type Language,
} from './index.ts';
import { english } from './languages/en.ts';
import { russian } from './languages/ru.ts';
import {
  languageProblems,
  markAsThird,
  thirdLanguage,
  thirdLanguageCode,
} from './testing/index.ts';

const languages = Object.entries(interfaceCatalogue.languages);

describe('the catalogue is whole', () => {
  it('is written in Russian and English, Russian first and for whoever prefers neither', () => {
    expect(languageCodes(interfaceCatalogue)).toEqual(['ru', 'en']);
    expect(interfaceCatalogue.fallback).toBe('ru');
    expect([...supportedLocales]).toEqual(languageCodes(interfaceCatalogue));
    expect(defaultLocale).toBe(interfaceCatalogue.fallback);
  });

  it.each(languages)(
    'has in "%s" a text for every key, with the same places and every plural form',
    (_code, language) => {
      expect(languageProblems(language)).toEqual([]);
    },
  );

  it.each(languages)('has in "%s" exactly the keys of the catalogue', (_code, language) => {
    expect(Object.keys(language.messages).sort()).toEqual([...messageKeys].sort());
  });

  it('keeps every key in an area, and every area in use', () => {
    const used = new Set(messageKeys.map((key) => key.slice(0, key.indexOf('.'))));

    expect([...used].sort()).toEqual([...messageAreas].sort());
  });

  it('writes the name of a language in that language', () => {
    expect(languageChoices(interfaceCatalogue)).toEqual([
      { code: 'ru', name: 'Русский' },
      { code: 'en', name: 'English' },
    ]);
  });

  it.each(languages)(
    'gives in "%s" every error code its own message, apart from the general one',
    (code) => {
      const errors = messageKeys.filter((key) => key.startsWith('error.'));
      const texts = errors.map((key) => textOf(interfaceCatalogue, code, key));

      expect(errors.length).toBeGreaterThan(1);
      expect(new Set(texts).size).toBe(texts.length);
    },
  );
});

describe('the check of a language finds what is wrong with it', () => {
  const withText = (key: string, text: string): Language => ({
    ...russian,
    messages: { ...russian.messages, [key]: text },
  });

  it('finds a missing text and an empty one', () => {
    const { 'app.name': _removed, ...rest } = russian.messages;

    expect(languageProblems({ ...russian, messages: rest as Language['messages'] })).toEqual([
      'app.name: no text',
    ]);
    expect(languageProblems(withText('app.tagline', '  '))).toEqual(['app.tagline: no text']);
  });

  it('finds a key the catalogue does not have', () => {
    expect(languageProblems(withText('app.nonsense', 'x'))).toEqual([
      'app.nonsense: no such key in the catalogue',
    ]);
  });

  it('finds a place that was lost or renamed in translation', () => {
    expect(languageProblems(withText('settings.deviceData.ready', 'Готово, {versia}.'))).toEqual([
      'settings.deviceData.ready: has the places {versia}, the catalogue asks for {version}',
    ]);
  });

  it('finds a text that cannot be read', () => {
    const [problem = ''] = languageProblems(withText('app.tagline', 'Прогулка {'));

    expect(problem).toMatch(/^app\.tagline: .*cannot be read/);
  });

  it('finds a plural form the language needs and the text does not write', () => {
    expect(
      languageProblems(withText('count.places', '{count, plural, one {# место} other {# мест}}')),
    ).toEqual([
      'count.places: the choice by {count} has no form "few"',
      'count.places: the choice by {count} has no form "many"',
    ]);
  });

  it('finds a plural form the language never chooses', () => {
    expect(
      languageProblems({
        ...english,
        messages: {
          ...english.messages,
          'count.places': '{count, plural, one {# Place} few {# Places} other {# Places}}',
        },
      }),
    ).toEqual([
      'count.places: the choice by {count} writes the form "few", which the plural rule of the language never chooses',
    ]);
  });

  it('finds a plural rule that cannot be read', () => {
    const [problem = ''] = languageProblems({ ...russian, plural: { one: 'n is 1' } });

    expect(problem).toMatch(/plural rule/);
  });
});

describe('textOf', () => {
  it('puts a value into its place', () => {
    expect(translate('en', 'settings.deviceData.ready', { version: 3 })).toBe(
      'Ready, version 3 of the structure.',
    );
  });

  it('leaves a place without a value as written', () => {
    expect(translate('en', 'settings.deviceData.ready', {})).toContain('{version}');
  });

  it.each([
    [1, '1 place', '1 место'],
    [2, '2 places', '2 места'],
    [5, '5 places', '5 мест'],
    [11, '11 places', '11 мест'],
    [21, '21 places', '21 место'],
    [22, '22 places', '22 места'],
    [0, '0 places', '0 мест'],
  ])('writes %i with the form of the word the language asks for', (count, inEnglish, inRussian) => {
    expect(translate('en', 'count.places', { count })).toBe(inEnglish);
    expect(translate('ru', 'count.places', { count })).toBe(inRussian);
  });

  it('reads the fallback language for a language the catalogue does not have', () => {
    expect(textOf(interfaceCatalogue, 'xx', 'settings.title')).toBe(
      textOf(interfaceCatalogue, 'ru', 'settings.title'),
    );
  });
});

describe('errorMessageKey', () => {
  it('finds the message of a code by the code', () => {
    expect(errorMessageKey('request.invalid')).toBe('error.request.invalid');
  });

  it('gives a code it has never heard of the general message', () => {
    expect(errorMessageKey('routes.something-new')).toBe('error.unknown');
    expect(errorMessageKey('')).toBe('error.unknown');
    expect(errorMessageKey('toString')).toBe('error.unknown');
  });
});

describe('matchLanguage', () => {
  it('ignores the region and the script of a preference', () => {
    expect(matchLocale(['en-001'])).toBe('en');
    expect(matchLocale(['ru_Cyrl'])).toBe('ru');
    expect(matchLocale(['EN'])).toBe('en');
  });

  it('takes the first preference the interface has', () => {
    expect(matchLocale(['pl', 'be', 'en', 'ru'])).toBe('en');
  });

  it('falls back to the default language', () => {
    expect(matchLocale([])).toBe('ru');
    expect(matchLocale(['pl', ''])).toBe('ru');
    expect(matchLocale(['*', 'english', '-en'])).toBe('ru');
  });

  it('prefers a language with its script or region when the catalogue has exactly that', () => {
    const catalogue = withLanguages(interfaceCatalogue, { 'en-Latn': russian });

    expect(matchLanguage(catalogue, ['en-latn-001'])).toBe('en-Latn');
    expect(matchLanguage(catalogue, ['en-001'])).toBe('en');
  });
});

describe('isLocale', () => {
  it('tells a language the interface is written in from another', () => {
    expect(isLocale('ru')).toBe(true);
    expect(isLocale('be')).toBe(false);
  });
});

describe('resolveLanguage: whose word decides the language of the interface (PRF-7)', () => {
  it('takes the choice of the person before the language of the device', () => {
    expect(resolveLanguage(interfaceCatalogue, { chosen: 'en', preferred: ['ru'] })).toBe('en');
  });

  it('takes the language of the device when the person has chosen none', () => {
    expect(resolveLanguage(interfaceCatalogue, { chosen: null, preferred: ['en-001'] })).toBe('en');
  });

  it('falls back to Russian when the device speaks a language the interface lacks', () => {
    expect(resolveLanguage(interfaceCatalogue, { chosen: null, preferred: ['pl'] })).toBe('ru');
    expect(resolveLanguage(interfaceCatalogue, { chosen: null, preferred: [] })).toBe('ru');
  });

  it('passes over a choice the catalogue no longer has', () => {
    expect(resolveLanguage(interfaceCatalogue, { chosen: 'xx', preferred: ['en'] })).toBe('en');
  });
});

describe('a third language is added by its texts alone (I18N-3)', () => {
  const catalogue = withLanguages(interfaceCatalogue, { [thirdLanguageCode]: thirdLanguage });

  it('passes the check every language is held to', () => {
    expect(languageProblems(thirdLanguage)).toEqual([]);
  });

  it('is offered after the two, under its own name', () => {
    expect(languageChoices(catalogue)).toEqual([
      { code: 'ru', name: 'Русский' },
      { code: 'en', name: 'English' },
      { code: thirdLanguageCode, name: 'Qaa' },
    ]);
    expect(hasLanguage(catalogue, thirdLanguageCode)).toBe(true);
    expect(hasLanguage(interfaceCatalogue, thirdLanguageCode)).toBe(false);
  });

  it('is chosen for a person who asks for it, by choice or by device', () => {
    expect(resolveLanguage(catalogue, { chosen: thirdLanguageCode, preferred: ['ru'] })).toBe(
      thirdLanguageCode,
    );
    expect(matchLanguage(catalogue, [`${thirdLanguageCode}-Latn`, 'en'])).toBe(thirdLanguageCode);
  });

  it('gives a translator that speaks it: texts, plural forms, errors, dates', () => {
    const translator = createTranslator(catalogue, thirdLanguageCode);

    expect(translator.locale).toBe(thirdLanguageCode);
    expect(translator.t('settings.title')).toBe(markAsThird('Settings'));
    expect(translator.t('count.places', { count: 1 })).toBe(markAsThird('1 place'));
    expect(translator.t('count.places', { count: 3 })).toBe(markAsThird('3 places'));
    expect(translator.error('access.refused')).toBe(
      markAsThird(translate('en', 'error.access.refused')),
    );
    expect(translator.error('never.heard-of')).toBe(markAsThird(translate('en', 'error.unknown')));
    expect(translator.date(Date.UTC(2026, 2, 1), 'UTC')).not.toBe('');
  });

  it('refuses a catalogue whose fallback language has no texts', () => {
    expect(() => createCatalogue({ [thirdLanguageCode]: thirdLanguage }, 'ru')).toThrow(/fallback/);
  });
});

describe('quotations a value puts inside another', () => {
  it('nest as each language writes them, on every surface that takes texts from the catalogue', () => {
    expect(
      textOf(interfaceCatalogue, 'ru', 'routes.violation.no-path', { name: 'Пекарня «Корица»' }),
    ).toBe('К месту «Пекарня „Корица“» не пройти пешком');
    expect(
      createTranslator(interfaceCatalogue, 'en').t('routes.versions.option', {
        character: 'the “Quiet” one',
      }),
    ).toBe('option “the ‘Quiet’ one”');
  });
});

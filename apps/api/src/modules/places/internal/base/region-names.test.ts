import { describe, expect, it } from 'vitest';

import type { TransliterationScheme } from '../names/transliteration.ts';
import { regionNamesIn } from './region-names.ts';

/** A scheme of an invented script: enough letters for the names below. */
const scheme: TransliterationScheme = {
  from: 'xx',
  into: ['en', 'de'],
  consonants: 'бвгд',
  rules: [
    ['а', 'a'],
    ['б', 'b'],
    ['в', 'v'],
    ['о', 'o'],
    ['д', 'd'],
  ],
};

describe('the names of a region in the output languages of its country (S1.3-08)', () => {
  it('keeps the names its data gives', () => {
    expect(
      regionNamesIn(
        [
          { locale: 'xx', name: 'Вода' },
          { locale: 'en', name: 'Waterland' },
        ],
        ['xx', 'en'],
        [scheme],
      ),
    ).toEqual([
      { locale: 'xx', name: 'Вода' },
      { locale: 'en', name: 'Waterland' },
    ]);
  });

  it('romanises the local name by the country’s scheme into a language it lacks', () => {
    expect(regionNamesIn([{ locale: 'xx', name: 'Вода Бабо' }], ['xx', 'en'], [scheme])).toEqual([
      { locale: 'xx', name: 'Вода Бабо' },
      { locale: 'en', name: 'Voda Babo' },
    ]);
  });

  it('writes the local name as it is where no scheme reaches the language', () => {
    expect(regionNamesIn([{ locale: 'xx', name: 'Вода' }], ['xx', 'fr'], [scheme])).toEqual([
      { locale: 'xx', name: 'Вода' },
      { locale: 'fr', name: 'Вода' },
    ]);
  });

  it('romanises from another language the region is named in when the local one has no scheme', () => {
    expect(
      regionNamesIn(
        [
          { locale: 'zz', name: 'Ова' },
          { locale: 'xx', name: 'Вода' },
        ],
        ['zz', 'xx', 'de'],
        [scheme],
      ),
    ).toEqual([
      { locale: 'zz', name: 'Ова' },
      { locale: 'xx', name: 'Вода' },
      { locale: 'de', name: 'Voda' },
    ]);
  });

  it('makes up no name for a region its data names in no language', () => {
    expect(regionNamesIn([], ['xx', 'en'], [scheme])).toEqual([]);
  });
});

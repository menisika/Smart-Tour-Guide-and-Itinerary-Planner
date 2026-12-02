import { describe, expect, it } from 'vitest';

import { parseAcceptLanguage } from './preferences.ts';

describe('parseAcceptLanguage', () => {
  it('puts the languages in the order the browser wants them', () => {
    expect(parseAcceptLanguage('ru;q=0.5, en-001, en;q=0.8')).toEqual(['en-001', 'en', 'ru']);
  });

  it('keeps the order of the header among languages of one weight', () => {
    expect(parseAcceptLanguage('en,ru')).toEqual(['en', 'ru']);
    expect(parseAcceptLanguage('ru;q=0.7,en;q=0.7')).toEqual(['ru', 'en']);
  });

  it('leaves out a language that is refused, the wildcard and what it cannot read', () => {
    expect(parseAcceptLanguage('en;q=0, *;q=0.5, ru, not_a_tag, ;q=1')).toEqual(['ru']);
  });

  it('reads a weight it cannot read as no weight at all', () => {
    expect(parseAcceptLanguage('ru;q=high, en;q=0.9')).toEqual(['ru', 'en']);
  });

  it.each([null, undefined, '', '   '])('gives no language for the header %j', (header) => {
    expect(parseAcceptLanguage(header)).toEqual([]);
  });
});

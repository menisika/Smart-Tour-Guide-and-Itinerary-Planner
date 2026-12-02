import { describe, expect, it } from 'vitest';

import { english } from './languages/en.ts';
import { russian } from './languages/ru.ts';
import { categoriesOf, pluralCategory, type PluralRules } from './plural.ts';

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

describe('pluralCategory', () => {
  it('gives every number the form `other` in a language with no rules', () => {
    for (const count of [0, 1, 2, 5, 11, 21, 100]) {
      expect(pluralCategory({}, count)).toBe('other');
    }
  });

  it('reads a value, a list, a range, a remainder, `and`, `or` and `!=`', () => {
    const rules: PluralRules = {
      zero: 'n = 0',
      one: 'i = 1, 21 and v = 0',
      two: 'n % 10 = 2 and n % 100 != 12',
      few: 'n = 3..4 or n = 7',
      many: 'n % 100 = 11..14, 99',
    };

    expect(range(0, 4).map((count) => pluralCategory(rules, count))).toEqual([
      'zero',
      'one',
      'two',
      'few',
      'few',
    ]);
    expect(pluralCategory(rules, 21)).toBe('one');
    expect(pluralCategory(rules, 22)).toBe('two');
    expect(pluralCategory(rules, 12)).toBe('many');
    expect(pluralCategory(rules, 7)).toBe('few');
    expect(pluralCategory(rules, 199)).toBe('many');
    expect(pluralCategory(rules, 5)).toBe('other');
  });

  it('counts a negative number as its absolute value', () => {
    expect(pluralCategory(english.plural, -1)).toBe('one');
    expect(pluralCategory(russian.plural, -3)).toBe('few');
  });

  it('knows a fraction from a whole number', () => {
    expect(pluralCategory(english.plural, 1.5)).toBe('other');
    expect(pluralCategory(russian.plural, 1.5)).toBe('other');
    expect(pluralCategory({ few: 'n = 1..2' }, 1.5)).toBe('other');
    expect(pluralCategory({ few: 'v = 1 and f = 5' }, 1.5)).toBe('few');
  });

  it('gives a number that is no count the form `other`', () => {
    for (const count of [Number.NaN, Number.POSITIVE_INFINITY, 1e30]) {
      expect(pluralCategory(russian.plural, count)).toBe('other');
    }
  });

  it.each(['n is 1', 'n = ', 'x = 1', 'n % 0 = 1', 'n = 1 and'])(
    'refuses the rule "%s", which it cannot read',
    (rule) => {
      expect(() => pluralCategory({ one: rule }, 1)).toThrow(/plural rule/);
    },
  );
});

describe('the rules the languages state', () => {
  // The engine of the tests has the CLDR data; a phone's may not, which is
  // why a language carries its rule as text. Here the two are held together.
  it.each([
    ['en', english.plural],
    ['ru', russian.plural],
  ] as const)('agree with CLDR for "%s", for every count up to 1000', (code, rules) => {
    const cldr = new Intl.PluralRules(code);

    for (const count of range(0, 1000)) {
      expect(pluralCategory(rules, count), `${code}: ${count}`).toBe(cldr.select(count));
    }
    expect(categoriesOf(rules)).toEqual(
      [...cldr.resolvedOptions().pluralCategories].sort(
        (a, b) => categoriesOrder.indexOf(a) - categoriesOrder.indexOf(b),
      ),
    );
  });
});

const categoriesOrder: readonly string[] = ['zero', 'one', 'two', 'few', 'many', 'other'];

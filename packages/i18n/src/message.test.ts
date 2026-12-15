import { describe, expect, it } from 'vitest';

import { formatMessage, nestQuotes, shapeOf } from './message.ts';
import type { PluralRules } from './plural.ts';

const oneAndOther: PluralRules = { one: 'i = 1 and v = 0' };
const threeForms: PluralRules = {
  one: 'i % 10 = 1 and i % 100 != 11',
  few: 'i % 10 = 2..4 and i % 100 != 12..14',
};

describe('formatMessage', () => {
  it('returns a text without places as it is written', () => {
    expect(formatMessage('Nothing to fill in.', {}, {})).toBe('Nothing to fill in.');
  });

  it('puts each value into its place, as often as the place is written', () => {
    expect(formatMessage('{a} and {b}, then {a} again', { a: 'one', b: 2 }, {})).toBe(
      'one and 2, then one again',
    );
  });

  it('leaves a place without a value as written', () => {
    expect(formatMessage('Version {version}.', {}, {})).toBe('Version {version}.');
  });

  it('chooses the form of a word by the rule of the language', () => {
    const text = '{count, plural, one {# step} other {# steps}}';

    expect(formatMessage(text, { count: 1 }, oneAndOther)).toBe('1 step');
    expect(formatMessage(text, { count: 2 }, oneAndOther)).toBe('2 steps');
    expect(formatMessage(text, { count: 0 }, oneAndOther)).toBe('0 steps');
  });

  it('takes the form `other` when the language has a form the text does not write', () => {
    const text = '{count, plural, one {# a} other {# b}}';

    expect(formatMessage(text, { count: 3 }, threeForms)).toBe('3 b');
  });

  it('lets an exact number come before the rule', () => {
    const text = '{count, plural, =0 {nothing} one {# thing} other {# things}}';

    expect(formatMessage(text, { count: 0 }, oneAndOther)).toBe('nothing');
    expect(formatMessage(text, { count: 1 }, oneAndOther)).toBe('1 thing');
  });

  it('fills the places inside a form, and the words around the choice', () => {
    const text = 'In {where}: {count, plural, one {# stop, {name}} other {# stops, {name} first}}.';

    expect(formatMessage(text, { where: 'A', count: 4, name: 'B' }, oneAndOther)).toBe(
      'In A: 4 stops, B first.',
    );
  });

  it('reads a count given as text, and shows a missing one', () => {
    const text = '{count, plural, one {# step} other {# steps}}';

    expect(formatMessage(text, { count: '1' }, oneAndOther)).toBe('1 step');
    expect(formatMessage(text, {}, oneAndOther)).toBe('# steps');
  });

  it('keeps a `#` outside a choice of form as a letter', () => {
    expect(formatMessage('Stop #{number}', { number: 3 }, {})).toBe('Stop #3');
  });

  it.each([
    ['a brace that is not closed', 'Version {version'],
    ['a closing brace with nothing to close', 'Version version}'],
    ['a name that is no name', 'Version {the version}'],
    ['a choice other than of a plural form', '{count, select, a {x} other {y}}'],
    ['a choice without `other`', '{count, plural, one {# step}}'],
    ['a form given twice', '{count, plural, one {a} one {b} other {c}}'],
    ['a form that is not closed', '{count, plural, one {# step} other {# steps}'],
  ])('refuses %s', (_what, text) => {
    expect(() => formatMessage(text, {}, {})).toThrow(/cannot be read/);
  });
});

describe('nestQuotes', () => {
  it('gives a quotation inside a Russian one the inner marks', () => {
    expect(
      formatMessage('К месту «{name}» не пройти пешком', { name: 'Пекарня «Корица»' }, {}),
    ).toBe('К месту «Пекарня „Корица“» не пройти пешком');
  });

  it('gives a quotation inside an English one the inner marks', () => {
    expect(formatMessage('option “{character}”', { character: 'the “Old” one' }, {})).toBe(
      'option “the ‘Old’ one”',
    );
  });

  it('leaves a quotation that stands alone, and one beside another, as it is', () => {
    expect(nestQuotes('Пекарня «Корица»')).toBe('Пекарня «Корица»');
    expect(nestQuotes('«Беседка» и «Корица»')).toBe('«Беседка» и «Корица»');
    expect(nestQuotes('“like”, then “not interested”')).toBe('“like”, then “not interested”');
  });

  it('keeps inner marks written already, and a quotation of the other language', () => {
    expect(nestQuotes('«Пекарня „Корица“»')).toBe('«Пекарня „Корица“»');
    expect(nestQuotes('“Кафе «Беседка»”')).toBe('“Кафе «Беседка»”');
    expect(nestQuotes('«the “Old” bridge»')).toBe('«the “Old” bridge»');
  });

  it('leaves an apostrophe and a mark with nothing to close alone', () => {
    expect(nestQuotes('don’t steer round “Joe’s”')).toBe('don’t steer round “Joe’s”');
    expect(nestQuotes('Кафе «Беседка')).toBe('Кафе «Беседка');
    expect(nestQuotes('a » b')).toBe('a » b');
  });
});

describe('shapeOf', () => {
  it('names the places of a text once each, sorted', () => {
    expect(shapeOf('{b} {a} {b}')).toEqual({ places: ['a', 'b'], choices: [] });
  });

  it('names the forms of every choice, and the places inside them', () => {
    expect(shapeOf('{count, plural, one {# of {total}} other {# of {total}}} in {where}')).toEqual({
      places: ['count', 'total', 'where'],
      choices: [{ name: 'count', forms: ['one', 'other'] }],
    });
  });
});

import { describe, expect, it } from 'vitest';

import { normalisedName } from './names.ts';
import { plainText, templateCalls } from './wikitext.ts';

describe('just enough of wikitext', () => {
  it('finds the calls of the named templates in any case, nesting and links respected', () => {
    const calls = templateCalls(
      '{{See|name=A [[b|c]]|content=x {{price|1|2}} y|lat=1}} {{other|name=z}} {{Listing_X|name=q}}',
      ['see', 'listing x'],
    );
    expect(calls).toEqual([
      { name: 'see', params: { name: 'A [[b|c]]', content: 'x {{price|1|2}} y', lat: '1' } },
      { name: 'listing x', params: { name: 'q' } },
    ]);
  });

  it('stops at a template that never closes', () => {
    expect(templateCalls('{{see|name=a}} {{see|name=b', ['see'])).toEqual([
      { name: 'see', params: { name: 'a' } },
    ]);
  });

  it('turns a parameter into plain text', () => {
    expect(
      plainText("[[Target|The text]] and '''bold'''<ref name=a>note</ref><br/>{{t|x}} [[Plain]]"),
    ).toBe('The text and bold Plain');
  });
});

describe('names as a strict match compares them', () => {
  it('ignores case, punctuation, apostrophes, spacing and compatibility forms', () => {
    expect(normalisedName('  St.  Mary’s — Church ', {})).toBe('st marys church');
    expect(normalisedName('ﬁve', {})).toBe('five');
  });

  it('folds the letters the configuration names', () => {
    const folds = { ё: 'е', і: 'и' };
    expect(normalisedName('Ёлка', folds)).toBe(normalisedName('елка', folds));
    expect(normalisedName('Ёлка', {})).not.toBe(normalisedName('елка', {}));
  });
});

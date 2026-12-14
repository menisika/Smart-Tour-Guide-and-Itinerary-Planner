import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { chooseNames, decideName, type NameSettings, type SourceName } from './place-names.ts';
import { transliterate, transliterationSchemeSchema } from './transliteration.ts';

const dataDir = join(import.meta.dirname, '../../../../../data/transliteration');
const scheme = (file: string) =>
  transliterationSchemeSchema.parse(JSON.parse(readFileSync(join(dataDir, file), 'utf8')));
const national = scheme('be-national-2007.json');
const russian = scheme('ru-by-national-conventions.json');

describe('the romanisation of names, as data', () => {
  it('writes names of the local language as its national system does: ž, š, č, ŭ, the soft pairs, ie after a consonant', () => {
    expect(transliterate('Няміга', national)).toBe('Niamiha');
    expect(transliterate('Кастрычніцкая', national)).toBe('Kastryčnickaja');
    expect(transliterate('Першамайская', national)).toBe('Pieršamajskaja');
    expect(transliterate('Лёгкая', national)).toBe('Liohkaja');
    expect(transliterate('Шоўк', national)).toBe('Šoŭk');
    expect(transliterate('Юбілейная плошча', national)).toBe('Jubiliejnaja plošča');
    expect(transliterate('Ружа', national)).toBe('Ruža');
    expect(transliterate('Веча', national)).toBe('Vieča');
    expect(transliterate('Вольная', national)).toBe('Voĺnaja');
    expect(transliterate('Хата', national)).toBe('Chata');
  });

  it('keeps what no rule names: digits, Latin letters, quotes', () => {
    expect(transliterate('Кафе «Беседка» 24', russian)).toBe('Kafie «Biesiedka» 24');
  });

  it('applies the same conventions to Russian names, with щ, и and ъ', () => {
    expect(transliterate('Площадь', russian)).toBe('Ploščad');
    expect(transliterate('Подъезд', russian)).toBe('Podjezd');
    expect(transliterate('Старый колодец', russian)).toBe('Staryj kolodiec');
  });

  it('is the same text every time', () => {
    expect(transliterate('Пальмовая оранжерея', russian)).toBe(
      transliterate('Пальмовая оранжерея', russian),
    );
  });
});

const settings: NameSettings = {
  languages: ['ru', 'en'],
  rank: ['map', 'wikidata'],
  transliteration: [russian],
};

function given(
  sourceId: string,
  locale: string,
  name: string,
  local = false,
  recordId = `${sourceId}/1`,
): SourceName {
  return { sourceId, recordId, locale, name, local };
}

describe('the names of a Place in each language', () => {
  it('takes each language from the first Source of the rank that has it', () => {
    const names = chooseNames(
      [
        given('wikidata', 'en', 'Old Mill'),
        given('map', 'ru', 'Старая мельница', true),
        given('wikidata', 'ru', 'Мельница'),
      ],
      settings,
    );
    expect(Object.fromEntries(names)).toEqual({
      ru: {
        value: { name: 'Старая мельница', origin: 'source', local: true },
        from: { kind: 'source', sourceId: 'map', recordId: 'map/1' },
      },
      en: {
        value: { name: 'Old Mill', origin: 'source', local: false },
        from: { kind: 'source', sourceId: 'wikidata', recordId: 'wikidata/1' },
      },
    });
  });

  it('transliterates a language no Source names, from the local name, and marks it', () => {
    const names = chooseNames([given('map', 'ru', 'Старый колодец', true)], settings);
    expect(names.get('en')).toEqual({
      value: { name: 'Staryj kolodiec', origin: 'transliterated', local: false },
      from: { kind: 'transliteration', locale: 'ru' },
    });
  });

  it('gives a language no scheme reaches the local name as it is, marked', () => {
    const names = chooseNames([given('map', 'en', 'Cinnamon Bakery', true)], settings);
    expect(names.get('ru')?.value).toEqual({
      name: 'Cinnamon Bakery',
      origin: 'transliterated',
      local: false,
    });
  });

  it('names nothing a Source does not name, and leaves out a Source off the rank', () => {
    expect(chooseNames([], settings).size).toBe(0);
    expect(chooseNames([given('elsewhere', 'ru', 'Мельница', true)], settings).size).toBe(0);
  });

  it('does not depend on the order the names are given in', () => {
    const names = [
      given('wikidata', 'en', 'Old Mill', false, 'Q2'),
      given('wikidata', 'en', 'Mill', false, 'Q1'),
      given('map', 'ru', 'Мельница', true),
    ];
    expect(chooseNames(names, settings)).toEqual(chooseNames([...names].reverse(), settings));
    expect(chooseNames(names, settings).get('en')?.value.name).toBe('Mill');
  });
});

describe('what a chosen name does to the name a Place holds', () => {
  const name = (origin: 'source' | 'transliterated' | 'generated' | 'curator') => ({
    name: 'A',
    origin,
    local: false,
  });
  const chosen = (origin: 'source' | 'transliterated' | 'generated') => ({
    ...name(origin),
    name: 'B',
  });

  it("never replaces a Curator's name: a Source's other name goes to the Curator", () => {
    expect(decideName({ value: name('curator'), attributed: true }, chosen('source'), false)).toBe(
      'propose',
    );
    expect(
      decideName({ value: name('curator'), attributed: true }, chosen('generated'), true),
    ).toBe('keep');
    expect(
      decideName({ value: name('curator'), attributed: true }, chosen('transliterated'), true),
    ).toBe('keep');
  });

  it("replaces a transliteration by a Source's name, and a generated name too, but not the other way", () => {
    expect(
      decideName({ value: name('transliterated'), attributed: true }, chosen('source'), false),
    ).toBe('apply');
    expect(
      decideName({ value: name('transliterated'), attributed: false }, chosen('generated'), false),
    ).toBe('apply');
    expect(
      decideName({ value: name('generated'), attributed: true }, chosen('source'), false),
    ).toBe('apply');
    expect(
      decideName({ value: name('generated'), attributed: true }, chosen('transliterated'), false),
    ).toBe('keep');
    expect(
      decideName({ value: name('source'), attributed: true }, chosen('generated'), false),
    ).toBe('keep');
  });

  it('fills a language with no name, and leaves a name loaded from a seed unless a Curator looks', () => {
    expect(decideName({ value: null, attributed: false }, chosen('transliterated'), false)).toBe(
      'apply',
    );
    expect(decideName({ value: name('source'), attributed: false }, chosen('source'), false)).toBe(
      'keep',
    );
    expect(decideName({ value: name('source'), attributed: false }, chosen('source'), true)).toBe(
      'propose',
    );
  });
});

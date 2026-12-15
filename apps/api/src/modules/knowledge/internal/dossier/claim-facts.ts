/**
 * The facts of a Place read from the claims of its Wikidata item, with no
 * model (S1.11-01; `KNW-4`, `KNW-20`): one fact per property this table
 * names, stated in each language of the Stories from the labels of the items
 * it names. A property whose value has no label in a language is stated in
 * the languages that have one; a fact stated in none is not made.
 */
import type { ClaimValue, StoryLanguage, WikidataEntity } from '../sources/encyclopedia.ts';

/** A fact taken from a claim: the property, and its statement in each language. */
export interface ClaimFact {
  readonly property: string;
  readonly statements: Readonly<Partial<Record<StoryLanguage, string>>>;
}

type Phrase = Readonly<Record<StoryLanguage, (value: string) => string>>;

/**
 * The properties a Dossier reads, in the order its facts are listed, and how
 * each is said. A value is a label, a year, a decade, a century or a number.
 */
export const CLAIM_PHRASES: Readonly<Record<string, Phrase>> = {
  P31: { ru: (v) => `Что это: ${v}.`, en: (v) => `What it is: ${v}.` },
  P571: { ru: (v) => `Время создания: ${v}.`, en: (v) => `Built or founded: ${v}.` },
  P1619: { ru: (v) => `Открыт: ${v}.`, en: (v) => `Opened: ${v}.` },
  P84: { ru: (v) => `Архитектор: ${v}.`, en: (v) => `Architect: ${v}.` },
  P170: { ru: (v) => `Автор: ${v}.`, en: (v) => `Creator: ${v}.` },
  P149: { ru: (v) => `Архитектурный стиль: ${v}.`, en: (v) => `Architectural style: ${v}.` },
  P138: { ru: (v) => `Носит имя: ${v}.`, en: (v) => `Named after: ${v}.` },
  P547: { ru: (v) => `В память о: ${v}.`, en: (v) => `Commemorates: ${v}.` },
  P140: { ru: (v) => `Конфессия: ${v}.`, en: (v) => `Religion: ${v}.` },
  P1435: { ru: (v) => `Охранный статус: ${v}.`, en: (v) => `Heritage status: ${v}.` },
  P1101: { ru: (v) => `Этажей над землёй: ${v}.`, en: (v) => `Floors above ground: ${v}.` },
};

const ROMAN: readonly [number, string][] = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

function roman(value: number): string {
  let rest = value;
  let out = '';
  for (const [size, numeral] of ROMAN) {
    while (rest >= size) {
      out += numeral;
      rest -= size;
    }
  }
  return out;
}

const SUFFIXES: Readonly<Record<number, string>> = { 1: 'st', 2: 'nd', 3: 'rd' };

function ordinal(value: number): string {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (SUFFIXES[value % 10] ?? 'th');
  return `${String(value)}${suffix}`;
}

/** A time of Wikidata said at its precision: a year, a decade or a century; `null` before the common era or coarser. */
export function timeText(time: string, precision: number, language: StoryLanguage): string | null {
  const match = /^\+(\d{1,4})-/.exec(time);
  if (match === null) return null;
  const year = Number(match[1]);
  if (year <= 0) return null;
  if (precision >= 9) return String(year);
  if (precision === 8) {
    const decade = Math.floor(year / 10) * 10;
    return language === 'ru' ? `${String(decade)}-е годы` : `the ${String(decade)}s`;
  }
  if (precision === 7) {
    const century = Math.floor((year - 1) / 100) + 1;
    return language === 'ru' ? `${roman(century)} век` : `the ${ordinal(century)} century`;
  }
  return null;
}

/** The year a time of Wikidata names, where it names one. */
export function yearOf(value: ClaimValue): number | null {
  if (value.type !== 'time' || value.precision < 9) return null;
  const match = /^\+(\d{1,4})-/.exec(value.time);
  const year = match === null ? 0 : Number(match[1]);
  return year > 0 ? year : null;
}

function valueText(
  value: ClaimValue,
  language: StoryLanguage,
  labels: ReadonlyMap<string, WikidataEntity>,
): string | null {
  switch (value.type) {
    case 'item':
      return labels.get(value.id)?.labels[language] ?? null;
    case 'time':
      return timeText(value.time, value.precision, language);
    case 'quantity':
      return Number.isInteger(value.amount) && value.amount > 0 ? String(value.amount) : null;
  }
}

/** The facts of an item's claims, in the order of {@link CLAIM_PHRASES}. */
export function claimFacts(
  entity: WikidataEntity,
  labels: ReadonlyMap<string, WikidataEntity>,
  languages: readonly StoryLanguage[],
): ClaimFact[] {
  const facts: ClaimFact[] = [];
  for (const [property, phrase] of Object.entries(CLAIM_PHRASES)) {
    const values = entity.claims[property] ?? [];
    if (values.length === 0) continue;
    const statements: Partial<Record<StoryLanguage, string>> = {};
    for (const language of languages) {
      const said = [
        ...new Set(
          values
            .slice(0, 4)
            .map((value) => valueText(value, language, labels))
            .filter((one): one is string => one !== null && one.trim() !== ''),
        ),
      ];
      if (said.length > 0) statements[language] = phrase[language](said.join(', '));
    }
    if (Object.keys(statements).length > 0) facts.push({ property, statements });
  }
  return facts;
}

/** The items the claims a Dossier reads name: their labels are read next. */
export function namedItems(entity: WikidataEntity): string[] {
  return Object.keys(CLAIM_PHRASES).flatMap((property) =>
    (entity.claims[property] ?? [])
      .slice(0, 4)
      .flatMap((value) => (value.type === 'item' ? [value.id] : [])),
  );
}

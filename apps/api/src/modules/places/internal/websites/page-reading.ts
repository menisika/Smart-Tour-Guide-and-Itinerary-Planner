import { createHash } from 'node:crypto';

/**
 * What the website Freshness Check takes from a page, in memory, and keeps
 * (ADR-0031, points 3 and 17; `NFR-17`): the hash of what it read, the hours
 * its schema.org markup gives, the one fragment around a time range beside a
 * word about working time, and whether the page names the Place or its
 * street. Nothing else of the page leaves this function: no copy of it is
 * kept anywhere, the stored results of the workflow's steps included.
 */
export interface PageFacts {
  readonly sha256: string;
  /** What the markup says of the hours, as it says it — at most a few short values. */
  readonly markup: readonly MarkupHours[];
  /** The text around a time range beside a word about working time; `null` when there is none. */
  readonly fragment: string | null;
  readonly namesPlace: boolean;
  readonly namesStreet: boolean;
}

/** Hours as schema.org markup gives them. */
export type MarkupHours =
  /** `openingHours`: `Mo-Fr 10:00-19:00`. */
  | { readonly kind: 'text'; readonly value: string }
  /** `openingHoursSpecification`: the days, and when it opens and closes on them. */
  | {
      readonly kind: 'spec';
      readonly days: readonly string[];
      readonly opens: string;
      readonly closes: string;
    };

/** The most markup values kept, and the longest; more is no page of a Place. */
const MOST_MARKUP = 14;
const LONGEST_MARKUP = 200;
/** The longest fragment kept: a person reads it beside the hours of the base. */
export const LONGEST_FRAGMENT = 300;
/** How far before a time range a word about working time may stand. */
const WORD_REACH = 80;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  bdquo: '„',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) {
      return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    }
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** The text a person reads on a page: no script, no style, a line per block. */
export function textOf(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(
      /<\/(p|div|li|tr|td|th|h[1-6]|section|article|header|footer|dt|dd|table|ul|ol)\s*>/gi,
      '\n',
    )
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
}

// ── Markup ──────────────────────────────────────────────────────────────────

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

function shortText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text === '' || text.length > LONGEST_MARKUP ? null : text;
}

/** Walks the objects of JSON-LD, `@graph` included, for what they say of hours. */
function hoursInJson(node: unknown, found: MarkupHours[], depth = 0): void {
  if (depth > 8 || found.length >= MOST_MARKUP) return;
  if (Array.isArray(node)) {
    for (const one of node) hoursInJson(one, found, depth + 1);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  const object = node as Record<string, unknown>;
  for (const value of asArray(object['openingHours'])) {
    const text = shortText(value);
    if (text !== null && found.length < MOST_MARKUP) found.push({ kind: 'text', value: text });
  }
  for (const spec of asArray(object['openingHoursSpecification'])) {
    if (spec === null || typeof spec !== 'object') continue;
    const entry = spec as Record<string, unknown>;
    const days = asArray(entry['dayOfWeek'])
      .map(shortText)
      .filter((day): day is string => day !== null);
    const opens = shortText(entry['opens']);
    const closes = shortText(entry['closes']);
    if (days.length > 0 && opens !== null && closes !== null && found.length < MOST_MARKUP) {
      found.push({ kind: 'spec', days: days.slice(0, 7), opens, closes });
    }
  }
  for (const [key, value] of Object.entries(object)) {
    if (key === 'openingHours' || key === 'openingHoursSpecification') continue;
    if (value !== null && typeof value === 'object') hoursInJson(value, found, depth + 1);
  }
}

/** What the schema.org markup of a page — JSON-LD and microdata — says of its hours. */
export function markupOf(html: string): MarkupHours[] {
  const found: MarkupHours[] = [];
  const blocks = html.matchAll(
    /<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi,
  );
  for (const block of blocks) {
    try {
      hoursInJson(JSON.parse(block[1] ?? '') as unknown, found);
    } catch {
      // A block that is not JSON says nothing.
    }
  }
  for (const tag of html.matchAll(/<([a-z]+)\b([^>]*\bitemprop=["']openingHours["'][^>]*)>/gi)) {
    if (found.length >= MOST_MARKUP) break;
    const attributes = tag[2] ?? '';
    const given = /\b(?:content|datetime)=["']([^"']*)["']/i.exec(attributes)?.[1];
    let value: string | null = given === undefined ? null : shortText(decodeEntities(given));
    if (value === null) {
      const after = html.slice(tag.index + tag[0].length);
      const inner = /^([^<]*)</.exec(after)?.[1];
      value = inner === undefined ? null : shortText(decodeEntities(inner).replace(/\s+/g, ' '));
    }
    if (value !== null) found.push({ kind: 'text', value });
  }
  return found;
}

// ── The fragment ────────────────────────────────────────────────────────────

/** A time range: `10:00–21:00`, `10.00 - 21.00`, `10:00 до 21:00`. */
const TIME_RANGE =
  /(?<!\d)(?:[01]?\d|2[0-4])[:.][0-5]\d\s*(?:-|–|—|до|to|па|until)\s*(?:[01]?\d|2[0-4])[:.][0-5]\d(?![\d:])/giu;

/**
 * Words about working time, in the three languages the base of the first
 * country is read in — Russian, `be` and English —, as the beginnings of
 * words in lower case.
 */
const WORKING_WORDS: readonly string[] = [
  // ru
  'режим работы',
  'часы работы',
  'время работы',
  'график работы',
  'работаем',
  'открыт',
  'ежедневно',
  'без выходных',
  // be
  'рэжым працы',
  'гадзіны працы',
  'час працы',
  'графік працы',
  'працуем',
  'адкрыт',
  'штодня',
  'без выхадных',
  // en
  'opening hours',
  'opening times',
  'hours',
  'open',
  'daily',
];

/** A telephone number, an account, an index: digits a fragment never keeps (`NFR-17`). */
const PRIVATE_DIGITS = /\+?\d[\d\s().-]{6,}\d/g;

function wordBefore(lower: string, at: number): number | null {
  const from = Math.max(0, at - WORD_REACH);
  let best: number | null = null;
  for (const word of WORKING_WORDS) {
    let index = lower.indexOf(word, from);
    while (index >= 0 && index <= at) {
      const boundary = index === 0 || !/[\p{L}\d]/u.test(lower[index - 1] ?? '');
      if (boundary && (best === null || index < best)) best = index;
      index = lower.indexOf(word, index + 1);
    }
  }
  return best;
}

/**
 * The fragment around the first time range that stands beside a word about
 * working time: from that word to the end of the line of the last time range
 * that follows within the fragment's length, at most {@link LONGEST_FRAGMENT}
 * characters, with whatever looks like a telephone number left out.
 */
export function fragmentOf(text: string): string | null {
  const lower = text.toLowerCase();
  for (const range of text.matchAll(TIME_RANGE)) {
    const at = range.index;
    const word = wordBefore(lower, at);
    if (word === null) continue;
    // A line that begins shortly before the word is taken from its beginning.
    const lineStart = text.lastIndexOf('\n', word) + 1;
    const start = word - lineStart <= 40 ? lineStart : word;
    const limit = start + LONGEST_FRAGMENT;
    const firstEnd = at + range[0].length;
    let end = firstEnd;
    for (const next of text.slice(firstEnd, limit).matchAll(TIME_RANGE)) {
      end = firstEnd + next.index + next[0].length;
    }
    const lineEnd = text.indexOf('\n', end);
    const cut = Math.min(limit, lineEnd < 0 ? text.length : lineEnd);
    const fragment = text
      .slice(start, Math.max(cut, end))
      .slice(0, LONGEST_FRAGMENT)
      .replace(PRIVATE_DIGITS, '…')
      .replace(/\s+/g, ' ')
      .trim();
    return fragment === '' ? null : fragment;
  }
  return null;
}

// ── Names ───────────────────────────────────────────────────────────────────

/** Letters and digits only, in lower case, `ё` as `е`, one space between words. */
export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The parts of a name a page would write: the whole name, and what it quotes — `Корица` of `Пекарня «Корица»`. */
function namings(name: string): string[] {
  const parts = [plainWords(name)];
  for (const quoted of name.matchAll(/[«"“„']([^»"”“']{3,})[»"”“']/gu)) {
    parts.push(plainWords(quoted[1] ?? ''));
  }
  return parts.filter((part) => part.length >= 3);
}

function contains(page: string, words: string): boolean {
  return ` ${page} `.includes(` ${words} `);
}

/** Reads a page in memory and keeps only {@link PageFacts}. */
export function readWebsitePage(
  html: string,
  place: { readonly names: readonly string[]; readonly streets: readonly string[] },
): PageFacts {
  const text = textOf(html);
  const page = plainWords(text);
  return {
    sha256: createHash('sha256').update(html, 'utf8').digest('hex'),
    markup: markupOf(html),
    fragment: fragmentOf(text),
    namesPlace: place.names.some((name) => namings(name).some((part) => contains(page, part))),
    namesStreet: place.streets.some((street) => {
      const words = plainWords(street);
      return words.length >= 3 && contains(page, words);
    }),
  };
}

/**
 * What a Dossier is compiled from (S1.11-01; ADR-0011, points 1–3; `KNW-4`,
 * `KNW-20`): for each Place, the claims of its Wikidata item and the lead of
 * its articles of Wikipedia in the languages of the Stories, read through
 * Wikimedia's Action API with the client of every Source.
 *
 * - The item is read with its labels, its sitelinks and its last revision;
 *   the items its claims name are read again for their labels.
 * - An article is read as plain text, its lead section only, at its latest
 *   revision, with the revision's number and day. A lead longer than
 *   {@link LEAD_CHARACTERS} is cut at the end of a sentence.
 */
import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { WikimediaReading } from '../../../places/index.ts';

export const WIKIDATA_HOST = 'www.wikidata.org';

/** The languages Stories are written in, and articles read in (`KNW-11`, `KNW-20`). */
export const STORY_LANGUAGES = ['ru', 'en'] as const;
export type StoryLanguage = (typeof STORY_LANGUAGES)[number];

/** How much of a lead section is read, in characters: enough for a Story, within a free tier. */
export const LEAD_CHARACTERS = 2200;

/** How many items or titles one request names: 50 for Wikidata, 20 for extracts of Wikipedia. */
const ITEMS_PER_REQUEST = 50;
const EXTRACTS_PER_REQUEST = 20;

/** The licence of Wikipedia's text and of Wikidata's data. */
export const WIKIPEDIA_LICENCE = {
  licence: 'CC BY-SA 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
} as const;
export const WIKIDATA_LICENCE = {
  licence: 'CC0 1.0',
  licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
} as const;

/** A value of a claim, as a Dossier reads it. */
export type ClaimValue =
  | { readonly type: 'item'; readonly id: string }
  | { readonly type: 'time'; readonly time: string; readonly precision: number }
  | { readonly type: 'quantity'; readonly amount: number };

export interface WikidataEntity {
  readonly item: string;
  readonly revision: string | null;
  readonly revisedOn: string | null;
  readonly labels: Readonly<Partial<Record<StoryLanguage, string>>>;
  /** The title of its article in each language that has one. */
  readonly articles: Readonly<Partial<Record<StoryLanguage, string>>>;
  readonly claims: Readonly<Record<string, readonly ClaimValue[]>>;
}

export interface Article {
  readonly language: StoryLanguage;
  readonly title: string;
  readonly url: string;
  readonly revision: string;
  readonly revisedOn: string;
  /** The lead as plain text, cut at the end of a sentence. */
  readonly text: string;
}

const timeValueSchema = z.looseObject({ time: z.string(), precision: z.number().int() });
const quantityValueSchema = z.looseObject({ amount: z.string() });
const itemValueSchema = z.looseObject({ id: z.string() });

const claimSchema = z.looseObject({
  rank: z.string().optional(),
  mainsnak: z.looseObject({
    snaktype: z.string().optional(),
    datavalue: z.looseObject({ value: z.unknown() }).optional(),
  }),
});

const entitySchema = z.looseObject({
  id: z.string().optional(),
  missing: z.unknown().optional(),
  lastrevid: z.number().int().optional(),
  modified: z.string().optional(),
  labels: z.record(z.string(), z.looseObject({ value: z.string() })).optional(),
  sitelinks: z.record(z.string(), z.looseObject({ title: z.string() })).optional(),
  claims: z.record(z.string(), z.array(claimSchema)).optional(),
});

const entitiesSchema = z.looseObject({
  entities: z.record(z.string(), entitySchema).optional(),
});

const extractsSchema = z.looseObject({
  query: z
    .looseObject({
      normalized: z.array(z.looseObject({ from: z.string(), to: z.string() })).optional(),
      redirects: z.array(z.looseObject({ from: z.string(), to: z.string() })).optional(),
      pages: z
        .array(
          z.looseObject({
            title: z.string(),
            missing: z.unknown().optional(),
            extract: z.string().optional(),
            revisions: z
              .array(z.looseObject({ revid: z.number().int(), timestamp: z.string() }))
              .optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

function batches<Item>(items: readonly Item[], size: number): Item[][] {
  const out: Item[][] = [];
  for (let start = 0; start < items.length; start += size)
    out.push(items.slice(start, start + size));
  return out;
}

function claimValue(value: unknown): ClaimValue | null {
  const item = itemValueSchema.safeParse(value);
  if (item.success && /^Q[1-9][0-9]*$/.test(item.data.id))
    return { type: 'item', id: item.data.id };
  const time = timeValueSchema.safeParse(value);
  if (time.success) return { type: 'time', time: time.data.time, precision: time.data.precision };
  const quantity = quantityValueSchema.safeParse(value);
  if (quantity.success) {
    const amount = Number(quantity.data.amount);
    if (Number.isFinite(amount)) return { type: 'quantity', amount };
  }
  return null;
}

/** Reads items with their labels in the languages of the Stories, their articles and their claims. */
export async function readEntities(
  wikimedia: WikimediaReading,
  ids: readonly string[],
  props: 'labels' | 'labels|sitelinks|claims|info',
): Promise<ReadonlyMap<string, WikidataEntity>> {
  const entities = new Map<string, WikidataEntity>();
  for (const batch of batches([...new Set(ids)].sort(), ITEMS_PER_REQUEST)) {
    const answer = await wikimedia.action(
      'wikidata',
      WIKIDATA_HOST,
      {
        action: 'wbgetentities',
        ids: batch.join('|'),
        props,
        languages: STORY_LANGUAGES.join('|'),
        ...(props === 'labels'
          ? {}
          : { sitefilter: STORY_LANGUAGES.map((l) => `${l}wiki`).join('|') }),
      },
      entitiesSchema,
    );
    for (const [key, entity] of Object.entries(answer.entities ?? {})) {
      if (entity.missing !== undefined || !batch.includes(key)) continue;
      const labels: Partial<Record<StoryLanguage, string>> = {};
      const articles: Partial<Record<StoryLanguage, string>> = {};
      for (const language of STORY_LANGUAGES) {
        const label = entity.labels?.[language]?.value;
        if (label !== undefined) labels[language] = label;
        const title = entity.sitelinks?.[`${language}wiki`]?.title;
        if (title !== undefined) articles[language] = title;
      }
      const claims: Record<string, ClaimValue[]> = {};
      for (const [property, statements] of Object.entries(entity.claims ?? {})) {
        const preferred = statements.some((one) => one.rank === 'preferred');
        const values = statements
          .filter(
            (one) =>
              (preferred ? one.rank === 'preferred' : one.rank !== 'deprecated') &&
              (one.mainsnak.snaktype ?? 'value') === 'value',
          )
          .map((one) => claimValue(one.mainsnak.datavalue?.value))
          .filter((one): one is ClaimValue => one !== null);
        if (values.length > 0) claims[property] = values;
      }
      entities.set(key, {
        item: key,
        revision: entity.lastrevid === undefined ? null : String(entity.lastrevid),
        revisedOn: entity.modified === undefined ? null : entity.modified.slice(0, 10),
        labels,
        articles,
        claims,
      });
    }
  }
  return entities;
}

/** The address of an article. */
export function articleUrl(language: string, title: string): string {
  return `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

/** The address of an item. */
export function itemUrl(item: string): string {
  return `https://www.wikidata.org/wiki/${item}`;
}

/** A lead cut at the last end of a sentence within `limit` characters, its blank lines closed. */
export function leadOf(extract: string, limit = LEAD_CHARACTERS): string {
  const text = extract
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n');
  if (text.length <= limit) return text;
  const head = text.slice(0, limit);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'));
  return end > limit / 3 ? head.slice(0, end + 1) : head;
}

/** Reads the lead of each article, by its title, in one language. */
export async function readArticles(
  wikimedia: WikimediaReading,
  language: StoryLanguage,
  titles: readonly string[],
): Promise<ReadonlyMap<string, Article>> {
  const articles = new Map<string, Article>();
  for (const batch of batches([...new Set(titles)].sort(), EXTRACTS_PER_REQUEST)) {
    const answer = await wikimedia.action(
      'wikipedia',
      `${language}.wikipedia.org`,
      {
        action: 'query',
        prop: 'extracts|revisions',
        exintro: '1',
        explaintext: '1',
        exlimit: String(EXTRACTS_PER_REQUEST),
        rvprop: 'ids|timestamp',
        redirects: '1',
        titles: batch.join('|'),
      },
      extractsSchema,
    );
    const query = answer.query;
    // A title asked for may come back normalised and redirected: follow it to its page.
    const renamed = new Map<string, string>();
    for (const step of [...(query?.normalized ?? []), ...(query?.redirects ?? [])]) {
      renamed.set(step.from, step.to);
    }
    const pages = new Map((query?.pages ?? []).map((page) => [page.title, page]));
    for (const title of batch) {
      let shown = title;
      for (let hops = 0; hops < 3 && renamed.has(shown); hops += 1)
        shown = renamed.get(shown) ?? shown;
      const page = pages.get(shown);
      const revision = page?.revisions?.[0];
      if (page === undefined || page.missing !== undefined || revision === undefined) continue;
      const text = leadOf(page.extract ?? '');
      if (text === '') continue;
      articles.set(title, {
        language,
        title: page.title,
        url: articleUrl(language, page.title),
        revision: String(revision.revid),
        revisedOn: revision.timestamp.slice(0, 10),
        text,
      });
    }
  }
  return articles;
}

export function sha256Of(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * The Wikidata items of a city's Places, read in batches of fifty through
 * `wbgetentities` (ADR-0030, point 6), once per run: the Sources that read
 * Wikidata share what one run asked (`ObserveRequest.shared`).
 *
 * What is kept of an item is what the Sources of popularity read: the values
 * of its statements that are text or another item, deprecated ones left out,
 * and the sites it has a page on.
 */
import { z } from 'zod';

import { type ObserveRequest, SourceUnavailableError } from '../popularity-source.ts';
import { batchesOf, type WikimediaClient } from './wikimedia-client.ts';

export const WIKIDATA_HOST = 'www.wikidata.org';

/** An item as the Sources of popularity read it. */
export interface WikidataItem {
  /** The item a Place's tags name. */
  readonly item: string;
  /** The item it resolved to, when the one named was redirected; otherwise the same. */
  readonly resolved: string;
  /** The values of each property, in the order Wikidata gives them. */
  readonly claims: Readonly<Record<string, readonly string[]>>;
  /** The sites the item has a page on (`enwiki`, `ruwikivoyage`, …), in ascending order. */
  readonly sitelinks: readonly string[];
}

const snakValueSchema = z.union([z.string(), z.looseObject({ id: z.string() }), z.unknown()]);

const claimSchema = z.looseObject({
  rank: z.string().optional(),
  mainsnak: z.looseObject({
    snaktype: z.string().optional(),
    datavalue: z.looseObject({ value: snakValueSchema }).optional(),
  }),
});

const entitySchema = z.looseObject({
  id: z.string().optional(),
  missing: z.unknown().optional(),
  redirects: z.looseObject({ from: z.string(), to: z.string() }).optional(),
  claims: z.record(z.string(), z.array(claimSchema)).optional(),
  sitelinks: z.record(z.string(), z.unknown()).optional(),
});

/**
 * An answer of `wbgetentities`: the entities asked for, or an error. When one
 * of the ids names no entity at all, the error names it and no entity comes.
 */
export const wbgetentitiesSchema = z.looseObject({
  entities: z.record(z.string(), entitySchema).optional(),
  error: z.looseObject({ code: z.string(), id: z.string().optional() }).optional(),
});

function valueOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'id' in value) {
    const id = value.id;
    return typeof id === 'string' ? id : null;
  }
  return null;
}

/**
 * The entities of one batch. Wikidata answers a batch that names an id it has
 * never had with an error alone, which names that id: the batch is asked
 * again without it, at most once for each of its ids.
 */
async function entitiesOf(
  client: WikimediaClient,
  sourceId: string,
  batch: readonly string[],
): Promise<Readonly<Record<string, z.infer<typeof entitySchema>>>> {
  let asked = [...batch];
  while (asked.length > 0) {
    const answer = await client.action(
      sourceId,
      WIKIDATA_HOST,
      { action: 'wbgetentities', ids: asked.join('|'), props: 'claims|sitelinks' },
      wbgetentitiesSchema,
    );
    if (answer.entities !== undefined) return answer.entities;
    const unknown = answer.error?.code === 'no-such-entity' ? answer.error.id : undefined;
    if (unknown === undefined || !asked.includes(unknown)) {
      throw new SourceUnavailableError(
        sourceId,
        `${WIKIDATA_HOST} answered the error "${answer.error?.code ?? 'none'}" and no entity`,
      );
    }
    asked = asked.filter((id) => id !== unknown);
  }
  return {};
}

/** Reads the items, `ids` in batches; an item Wikidata does not have is left out. */
export async function readWikidataItems(
  client: WikimediaClient,
  sourceId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, WikidataItem>> {
  const items = new Map<string, WikidataItem>();
  for (const batch of batchesOf([...new Set(ids)].sort())) {
    const entities = await entitiesOf(client, sourceId, batch);
    for (const [key, entity] of Object.entries(entities)) {
      if (entity.missing !== undefined) continue;
      const resolved = entity.id ?? key;
      const asked = entity.redirects?.from ?? key;
      const claims: Record<string, string[]> = {};
      for (const [property, statements] of Object.entries(entity.claims ?? {})) {
        const values = statements
          .filter(
            (one) => one.rank !== 'deprecated' && (one.mainsnak.snaktype ?? 'value') === 'value',
          )
          .map((one) => valueOf(one.mainsnak.datavalue?.value))
          .filter((one): one is string => one !== null);
        if (values.length > 0) claims[property] = values;
      }
      const item: WikidataItem = {
        item: asked,
        resolved,
        claims,
        sitelinks: Object.keys(entity.sitelinks ?? {}).sort(),
      };
      for (const name of new Set([asked, key])) {
        if (batch.includes(name)) items.set(name, { ...item, item: name });
      }
    }
  }
  return items;
}

/** The items of the Places of a request, read once per run whichever Source asks first. */
export function itemsOfRun(
  client: WikimediaClient,
  sourceId: string,
  request: ObserveRequest,
): Promise<ReadonlyMap<string, WikidataItem>> {
  const ids = request.places
    .map((place) => place.wikidataItem)
    .filter((item): item is string => item !== null);
  return request.shared('wikidata-items', () => readWikidataItems(client, sourceId, ids));
}

/**
 * The language editions of Wikipedia among the sites of an item: a site whose
 * name ends in `wiki`, except the wikis of the movement that are not an
 * encyclopedia in one language.
 */
const NOT_A_WIKIPEDIA = new Set([
  'commonswiki',
  'foundationwiki',
  'incubatorwiki',
  'mediawikiwiki',
  'metawiki',
  'outreachwiki',
  'sourceswiki',
  'specieswiki',
  'testwiki',
  'testwikidatawiki',
  'wikidatawiki',
  'wikifunctionswiki',
  'wikimaniawiki',
]);

export function wikipediaSitesOf(item: WikidataItem): readonly string[] {
  return item.sitelinks.filter((site) => site.endsWith('wiki') && !NOT_A_WIKIPEDIA.has(site));
}

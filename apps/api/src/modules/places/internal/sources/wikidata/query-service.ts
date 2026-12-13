import { z } from 'zod';

import type { Boundary, GeoPoint } from '@promenade/contracts';

import { containsPoint, type DegreeBox, quartersOf, tilesOf } from '../area.ts';
import { type SourceClient, SourceUnavailableError } from '../source-client.ts';

/**
 * Which Wikidata items have coordinates in an area, asked of the query
 * service of Wikidata (S1.3-03; ADR-0030, point 14), with the revision each
 * is at.
 *
 * The query is plain SPARQL over the coordinates' values, with no service of
 * Blazegraph's own: it runs on the second version of the service (QLever,
 * `query-next.wikidata.org`), which does not offer `wikibase:box` and is the
 * one left after June 2027. How the area is cut, measured on 13 December
 * 2026 (`docs/development.md`, "Wikidata"): the box of the area is laid on a
 * grid of whole degrees, and every tile that shares ground with the area is
 * one query — a tile over the densest city of the first country holds about
 * 5 300 items and takes five seconds. A tile that holds more than the cap is
 * asked again as its four quarters, so that no answer is cut short and none
 * nears the service's deadline of 60 seconds.
 */
export interface QueryServiceSettings {
  /** The SPARQL endpoint. */
  readonly endpoint: string;
  /** The side of a tile, in degrees. */
  readonly tileDegrees: number;
  /** The most rows one query may answer before its tile is cut into quarters. */
  readonly tileCap: number;
  /** How many times a tile may be cut into quarters. */
  readonly deepestSplit: number;
}

/** The limit the requests to the query service fall under (`STATED_SOURCE_LIMITS`). */
export const QUERY_SERVICE_LIMIT = 'wikidata-query';

/** An item with coordinates in the area. */
export interface ListedItem {
  readonly item: string;
  /** Its coordinates that lie in the area, the first in the order of the answer. */
  readonly location: GeoPoint;
  /** The revision the query service knows it at. */
  readonly revision: string;
}

const ITEM_URI = /^http:\/\/www\.wikidata\.org\/entity\/(Q[1-9][0-9]*)$/;

const bindingSchema = z.looseObject({
  item: z.looseObject({ value: z.string() }),
  lat: z.looseObject({ value: z.string() }),
  lon: z.looseObject({ value: z.string() }),
  rev: z.looseObject({ value: z.string() }).optional(),
});

const answerSchema = z.looseObject({
  results: z.looseObject({ bindings: z.array(bindingSchema) }),
});

/** A number written in a query: plain decimals, at most seven places. */
function degreesOf(value: number): string {
  return value.toFixed(7);
}

/** The query of one tile: every item with an Earth coordinate in it, and its revision. */
export function tileQuery(box: DegreeBox, cap: number): string {
  return [
    'SELECT ?item ?lat ?lon ?rev WHERE {',
    '  ?item p:P625 ?statement .',
    '  ?statement psv:P625 ?value ; wikibase:rank ?rank .',
    '  FILTER(?rank != wikibase:DeprecatedRank)',
    '  ?value wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon ; wikibase:geoGlobe wd:Q2 .',
    `  FILTER(?lat >= ${degreesOf(box.south)} && ?lat < ${degreesOf(box.north)}`,
    `    && ?lon >= ${degreesOf(box.west)} && ?lon < ${degreesOf(box.east)})`,
    '  OPTIONAL { ?item schema:version ?rev }',
    '}',
    `ORDER BY ?item ?lat ?lon LIMIT ${String(cap + 1)}`,
  ].join('\n');
}

/** What one tile holds, cut into quarters while it holds more than the cap. */
async function rowsOfTile(
  client: SourceClient,
  sourceId: string,
  settings: QueryServiceSettings,
  box: DegreeBox,
  depth: number,
  signal: AbortSignal | undefined,
): Promise<z.infer<typeof bindingSchema>[]> {
  const url = `${settings.endpoint}?${new URLSearchParams({ query: tileQuery(box, settings.tileCap) }).toString()}`;
  const answer = await client.send(sourceId, url, {
    limit: QUERY_SERVICE_LIMIT,
    headers: { Accept: 'application/sparql-results+json' },
    ...(signal === undefined ? {} : { signal }),
  });
  let parsed: z.infer<typeof answerSchema>;
  try {
    parsed = answerSchema.parse(JSON.parse(await answer.text()));
  } catch (error) {
    throw new SourceUnavailableError(
      sourceId,
      `the query service answered with something this client does not read`,
      { cause: error },
    );
  }
  const rows = parsed.results.bindings;
  if (rows.length <= settings.tileCap) return rows;
  if (depth >= settings.deepestSplit) {
    throw new SourceUnavailableError(
      sourceId,
      `a tile of ${String(box.east - box.west)}° still holds more than ${String(settings.tileCap)} rows`,
    );
  }
  const quarters: z.infer<typeof bindingSchema>[] = [];
  for (const quarter of quartersOf(box)) {
    quarters.push(...(await rowsOfTile(client, sourceId, settings, quarter, depth + 1, signal)));
  }
  return quarters;
}

/**
 * The items with coordinates inside a boundary, in ascending order of item:
 * every tile of the boundary asked once, one after another, and what lies in
 * a tile but outside the boundary left out.
 */
export async function itemsInArea(
  client: SourceClient,
  sourceId: string,
  settings: QueryServiceSettings,
  boundary: Boundary,
  signal?: AbortSignal,
): Promise<ListedItem[]> {
  const items = new Map<string, ListedItem>();
  for (const tile of tilesOf(boundary, settings.tileDegrees)) {
    signal?.throwIfAborted();
    for (const row of await rowsOfTile(client, sourceId, settings, tile, 0, signal)) {
      const item = ITEM_URI.exec(row.item.value)?.[1];
      const location = { latitude: Number(row.lat.value), longitude: Number(row.lon.value) };
      if (
        item === undefined ||
        items.has(item) ||
        !Number.isFinite(location.latitude) ||
        !Number.isFinite(location.longitude) ||
        !containsPoint(boundary, location)
      ) {
        continue;
      }
      items.set(item, { item, location, revision: row.rev?.value ?? '' });
    }
  }
  return [...items.values()].sort((a, b) => itemOrder(a.item, b.item));
}

/** Items in the order of their numbers. */
export function itemOrder(a: string, b: string): number {
  const difference = BigInt(a.slice(1)) - BigInt(b.slice(1));
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

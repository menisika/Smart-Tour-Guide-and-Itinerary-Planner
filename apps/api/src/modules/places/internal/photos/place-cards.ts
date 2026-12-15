import type { Photo } from '@promenade/contracts';
import type { z } from 'zod';

import { type Database, sql } from '../../../../platform/database/index.ts';
import type {
  PlaceCard,
  PlaceCardsApi,
  PlacePhotosApi,
  WikimediaReading,
} from '../../places.api.ts';
import { WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import {
  defaultSourceClientSettings,
  SourceClient,
  type SourceFetch,
} from '../sources/source-client.ts';
import { RecordedSourceAnswers } from '../sources/source-recordings.ts';
import { placesWithItemsOf } from './place-photos.service.ts';

export interface PlaceCardsParts {
  readonly database: Database;
  readonly photos: PlacePhotosApi;
  /** The network the Sources are asked through. */
  readonly network: SourceFetch;
  readonly userAgent: string;
}

/**
 * What the knowledge module reads of the base of Places (`PlaceCardsApi`;
 * S1.11-01): the card of a Place — its kind, its names and its photograph —,
 * the Places of a city with a Wikidata item, and Wikimedia's wikis read
 * through the client of every Source, on the network or on recorded answers.
 */
export class PlaceCards implements PlaceCardsApi {
  constructor(private readonly parts: PlaceCardsParts) {}

  async placeCard(placeId: string): Promise<PlaceCard | null> {
    if (!/^[1-9][0-9]{0,18}$/.test(placeId)) return null;
    const { database } = this.parts;
    const found = await database.query<{
      city_id: string;
      kind_id: string;
      item: string | null;
    }>(sql`
      select place.city_id, place.kind_id, place.tags ->> 'wikidata' as item
        from places.place place
       where place.place_id = ${placeId}::bigint
         and place.merged_into_place_id is null
         and place.removed_at is null
         and not place.hidden
    `);
    const place = found.rows[0];
    if (place === undefined) return null;
    const names = await database.query<{ locale: string; name: string }>(sql`
      select locale, name from places.place_name
       where place_id = ${placeId}::bigint
       order by is_local desc, locale
    `);
    const photos: ReadonlyMap<string, Photo> = await this.parts.photos.photosOf([placeId]);
    const items = await placesWithItemsOf(database, place.city_id);
    const item = items.find((one) => one.placeId === placeId)?.item ?? place.item;
    return {
      placeId,
      cityId: place.city_id,
      kindId: place.kind_id,
      names: names.rows,
      photo: photos.get(placeId) ?? null,
      item: item !== null && /^Q[1-9][0-9]*$/.test(item) ? item : null,
    };
  }

  async placesWithItems(
    cityId: string,
    items: readonly string[] | null,
  ): Promise<readonly { readonly placeId: string; readonly item: string }[]> {
    const all = await placesWithItemsOf(this.parts.database, cityId);
    if (items === null) return all;
    const asked = new Set(items);
    return all.filter((place) => asked.has(place.item));
  }

  async wikimedia(recordings: string | null): Promise<WikimediaReading> {
    const fetch =
      recordings === null
        ? this.parts.network
        : (await RecordedSourceAnswers.read(recordings)).fetch;
    const sources = new SourceClient(fetch, {
      ...defaultSourceClientSettings,
      userAgent: this.parts.userAgent,
    });
    const client = new WikimediaClient(sources);
    return {
      action: <Answer>(
        sourceId: 'wikidata' | 'wikipedia',
        host: string,
        parameters: Readonly<Record<string, string>>,
        schema: z.ZodType<Answer>,
      ) => client.action(sourceId, host, parameters, schema),
      requests: () =>
        Object.fromEntries(
          (['wikidata', 'wikipedia'] as const).map((sourceId) => [
            sourceId,
            sources.tally(sourceId),
          ]),
        ),
    };
  }
}

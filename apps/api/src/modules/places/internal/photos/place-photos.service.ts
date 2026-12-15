import type { Photo } from '@promenade/contracts';

import { type Database, sql } from '../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../ports/object-store/index.ts';
import type { PhotoReadingReport, PlacePhotosApi } from '../../places.api.ts';
import { WikimediaClient } from '../popularity/connectors/wikimedia-client.ts';
import {
  defaultSourceClientSettings,
  SourceClient,
  type SourceFetch,
} from '../sources/source-client.ts';
import { RecordedSourceAnswers } from '../sources/source-recordings.ts';
import { PhotoReader, type PhotoWidths, WIKIDATA_SOURCE } from './photo-reader.ts';
import type { PhotoStore } from './photo-store.ts';

export interface PlacePhotosParts {
  readonly database: Database;
  readonly store: PhotoStore;
  readonly files: ObjectStore;
  /** The network the Sources are asked through. */
  readonly network: SourceFetch;
  readonly userAgent: string;
  readonly widths?: PhotoWidths;
}

/**
 * The photographs of Places (`PlacePhotosApi`): read through `PhotoReader`
 * over the client of every Source — on the network, or on the answers the
 * doubles of the fixed town serve — and given out with the addresses of the
 * public bucket the store serves them at.
 *
 * Reading is the work of a batch job: the client's waits are timers
 * (`docs/development.md`, "The Sources on one connector framework"). Giving
 * them out is one query, on the request of a Route.
 */
export class PlacePhotos implements PlacePhotosApi {
  constructor(private readonly parts: PlacePhotosParts) {}

  async photosOf(placeIds: readonly string[]): Promise<ReadonlyMap<string, Photo>> {
    const { files } = this.parts;
    const photos = new Map<string, Photo>();
    for (const stored of await this.parts.store.photosOf([...new Set(placeIds)])) {
      photos.set(stored.placeId, {
        url: files.publicLink(stored.small.key),
        largeUrl: files.publicLink(stored.large.key),
        author: stored.author,
        licence: stored.licence,
        licenceUrl: stored.licenceUrl,
        sourcePage: stored.filePage,
      });
    }
    return photos;
  }

  async readPhotos(request: {
    readonly cityId: string;
    readonly items: readonly string[] | null;
    readonly recordings: string | null;
    readonly now: Date;
  }): Promise<PhotoReadingReport> {
    const { parts } = this;
    const withItems = await this.placesWithItems(request.cityId);
    const asked = request.items === null ? null : new Set(request.items);
    const places = withItems.filter((place) => asked === null || asked.has(place.item));
    const found = new Set(places.map((place) => place.item));
    const unknownItems = [...(asked ?? [])].filter((item) => !found.has(item)).sort();

    const fetch =
      request.recordings === null
        ? parts.network
        : (await RecordedSourceAnswers.read(request.recordings)).fetch;
    const client = new SourceClient(fetch, {
      ...defaultSourceClientSettings,
      userAgent: parts.userAgent,
    });
    const reader = new PhotoReader({
      wikimedia: new WikimediaClient(client),
      files: parts.files,
      store: parts.store,
      ...(parts.widths === undefined ? {} : { widths: parts.widths }),
    });
    const report = await reader.read(places, request.now);
    return { cityId: request.cityId, unknownItems, ...report };
  }

  private placesWithItems(
    cityId: string,
  ): Promise<readonly { readonly placeId: string; readonly item: string }[]> {
    return placesWithItemsOf(this.parts.database, cityId);
  }
}

/**
 * The Places of a city that have a Wikidata item, with it: the item the
 * gathering linked to the Place, else the one its map record names (its
 * `wikidata` tag, as a city made from its extract keeps it). A hidden,
 * merged or removed Place has none to show.
 */
export async function placesWithItemsOf(
  database: Database,
  cityId: string,
): Promise<readonly { readonly placeId: string; readonly item: string }[]> {
  const found = await database.query<{ place_id: string; item: string }>(sql`
    select place.place_id::text as place_id,
           coalesce(link.record_id, place.tags ->> 'wikidata') as item
      from places.place place
      left join lateral (
        select linked.record_id
          from places.source_link linked
         where linked.place_id = place.place_id
           and linked.source_id = ${WIKIDATA_SOURCE}
           and linked.gone_since is null
         order by linked.linked_at, linked.record_id
         limit 1
      ) link on true
     where place.city_id = ${cityId}
       and place.merged_into_place_id is null
       and place.removed_at is null
       and not place.hidden
       and coalesce(link.record_id, place.tags ->> 'wikidata') ~ '^Q[1-9][0-9]*$'
     order by place.place_id
  `);
  return found.rows.map((row) => ({ placeId: row.place_id, item: row.item }));
}

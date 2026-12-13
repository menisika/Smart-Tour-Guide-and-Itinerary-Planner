import { z } from 'zod';

import type { SourceSnapshots } from '../../sources/source-snapshots.ts';
import type {
  ObserveRequest,
  PopularityObservation,
  PopularitySource,
  SourceReading,
} from '../popularity-source.ts';
import { keepAnswers } from './answers-document.ts';
import { itemsOfRun, WIKIDATA_HOST, wikipediaSitesOf } from './wikidata-items.ts';
import type { WikimediaClient } from './wikimedia-client.ts';

/** The connector reads no options of its own; the levels are the markers of its settings. */
export const articleLanguagesOptionsSchema = z.strictObject({});

/**
 * In how many languages of Wikipedia a Place has an article, read from the
 * sites of the Wikidata item its tags name (ADR-0015, point 7): a marker of
 * significance whose level is the number of languages. An item with no
 * article has the level 0; a Place with no item is unknown to it.
 */
export class ArticleLanguagesConnector implements PopularitySource {
  readonly sourceId = 'wikidata-languages';
  readonly family = 'significance';
  readonly reach = 'places-with-a-wikidata-item';
  readonly missing = 'unknown';
  readonly licence = 'open';
  readonly licenceName = 'CC0-1.0';

  constructor(
    private readonly client: WikimediaClient,
    private readonly snapshots: SourceSnapshots,
  ) {}

  async observe(request: ObserveRequest): Promise<SourceReading> {
    articleLanguagesOptionsSchema.parse(request.options);
    // A city whose Places name no item asks Wikidata for nothing and keeps no document.
    if (!request.places.some((place) => place.wikidataItem !== null)) {
      return { period: request.day, snapshot: null, observations: [] };
    }
    const items = await itemsOfRun(this.client, this.sourceId, request);

    const observations: PopularityObservation[] = [];
    for (const place of request.places) {
      const item = place.wikidataItem === null ? undefined : items.get(place.wikidataItem);
      if (item === undefined) continue;
      observations.push({
        placeId: place.placeId,
        found: true,
        value: wikipediaSitesOf(item).length,
        record: item.resolved,
        match: 'link',
        matchScore: null,
      });
    }

    const read = [...items.values()]
      .sort((a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0))
      .map((item) => ({
        item: item.item,
        resolved: item.resolved,
        wikipedias: [...wikipediaSitesOf(item)],
      }));
    const snapshot = await keepAnswers(this.snapshots, {
      sourceId: this.sourceId,
      address: `https://${WIKIDATA_HOST}/w/api.php?action=wbgetentities`,
      day: request.day,
      content: { source: this.sourceId, items: read },
    });

    return { period: request.day, snapshot, observations };
  }
}

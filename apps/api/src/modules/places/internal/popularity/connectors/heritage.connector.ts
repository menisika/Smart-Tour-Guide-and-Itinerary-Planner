import { z } from 'zod';

import type { SourceSnapshots } from '../../sources/source-snapshots.ts';
import type {
  ObserveRequest,
  PopularityObservation,
  PopularitySource,
  SourceReading,
} from '../popularity-source.ts';
import { keepAnswers } from './answers-document.ts';
import { itemsOfRun, WIKIDATA_HOST, type WikidataItem } from './wikidata-items.ts';
import type { WikimediaClient } from './wikimedia-client.ts';

const propertySchema = z.string().regex(/^P[1-9][0-9]*$/);

/**
 * How the heritage of an item is read — the Source's own identifiers, as
 * data: the property of a heritage designation, the level of a designation
 * that says more than "listed", and the register codes whose characters
 * carry the category.
 */
export const heritageOptionsSchema = z.strictObject({
  designationProperty: propertySchema,
  /** The level of a designation item; any other designation is `listedLevel`. */
  designationLevels: z.record(z.string(), z.number()),
  /** The level of a Place that is listed and whose category is not known. */
  listedLevel: z.number(),
  registerCodes: z.array(
    z.strictObject({
      property: propertySchema,
      /** The position of the character that is the category, counted from 0. */
      categoryAt: z.int().min(0),
      /** The level of each category character. */
      levels: z.record(z.string(), z.number()),
      /** A code holding it is a part of an object, listed without a category of its own. */
      partSeparator: z.string().min(1).nullable(),
    }),
  ),
});
export type HeritageOptions = z.infer<typeof heritageOptionsSchema>;

/** The level of heritage an item has under the options, or `null` when it is not listed. */
export function heritageLevelOf(item: WikidataItem, options: HeritageOptions): number | null {
  const levels: number[] = [];
  for (const designation of item.claims[options.designationProperty] ?? []) {
    levels.push(options.designationLevels[designation] ?? options.listedLevel);
  }
  for (const register of options.registerCodes) {
    for (const written of item.claims[register.property] ?? []) {
      const code = written.trim();
      if (code === '') continue;
      if (register.partSeparator !== null && code.includes(register.partSeparator)) {
        levels.push(options.listedLevel);
        continue;
      }
      const category = Array.from(code)[register.categoryAt];
      levels.push(
        (category === undefined ? undefined : register.levels[category]) ?? options.listedLevel,
      );
    }
  }
  return levels.length === 0 ? null : Math.max(...levels);
}

/**
 * The heritage category of a Place, read from the Wikidata item its tags name
 * (ADR-0015, point 7): a marker of significance. A Place whose item is not
 * listed, and a Place with no item, is unknown to it.
 */
export class HeritageConnector implements PopularitySource {
  readonly sourceId = 'wikidata-heritage';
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
    const options = heritageOptionsSchema.parse(request.options);
    // A city whose Places name no item asks Wikidata for nothing and keeps no document.
    if (!request.places.some((place) => place.wikidataItem !== null)) {
      return { period: request.day, snapshot: null, observations: [] };
    }
    const items = await itemsOfRun(this.client, this.sourceId, request);
    const properties = [
      options.designationProperty,
      ...options.registerCodes.map((register) => register.property),
    ];

    const observations: PopularityObservation[] = [];
    for (const place of request.places) {
      const item = place.wikidataItem === null ? undefined : items.get(place.wikidataItem);
      if (item === undefined) continue;
      const level = heritageLevelOf(item, options);
      if (level === null) continue;
      observations.push({
        placeId: place.placeId,
        found: true,
        value: level,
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
        claims: Object.fromEntries(
          properties
            .filter((property) => item.claims[property] !== undefined)
            .map((property) => [property, [...(item.claims[property] ?? [])]]),
        ),
      }));
    const snapshot = await keepAnswers(this.snapshots, {
      sourceId: this.sourceId,
      address: `https://${WIKIDATA_HOST}/w/api.php?action=wbgetentities`,
      day: request.day,
      content: { source: this.sourceId, options, items: read },
    });

    return { period: request.day, snapshot, observations };
  }
}

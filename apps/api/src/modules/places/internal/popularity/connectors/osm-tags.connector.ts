import { z } from 'zod';

import type {
  ObserveRequest,
  PopularityObservation,
  PopularitySource,
  SourceReading,
} from '../popularity-source.ts';

/** Which tags are markers, and the level of each; a `value` of `null` matches any value. */
export const osmTagsOptionsSchema = z.strictObject({
  tags: z.array(
    z.strictObject({
      key: z.string().min(1),
      value: z.string().min(1).nullable(),
      level: z.number(),
    }),
  ),
});
export type OsmTagsOptions = z.infer<typeof osmTagsOptionsSchema>;

/**
 * Markers of significance read from the tags the base holds for a Place —
 * `tourism=attraction` among them (ADR-0015, point 7). It reads no file and
 * no service, so its reading has no snapshot: the tags are those of the seed
 * the base was loaded from. A Place with none of the tags is unknown to it.
 */
export class OsmTagsConnector implements PopularitySource {
  readonly sourceId = 'osm-tags';
  readonly family = 'significance';
  readonly reach = 'every-place-of-the-city';
  readonly missing = 'unknown';
  readonly licence = 'open';
  readonly licenceName = 'ODbL-1.0';

  observe(request: ObserveRequest): Promise<SourceReading> {
    const options = osmTagsOptionsSchema.parse(request.options);
    const observations: PopularityObservation[] = [];

    for (const place of request.places) {
      let best: { level: number; record: string } | null = null;
      for (const tag of options.tags) {
        const value = place.tags[tag.key];
        if (value === undefined || (tag.value !== null && value !== tag.value)) continue;
        if (best === null || tag.level > best.level) {
          best = { level: tag.level, record: `${tag.key}=${value}` };
        }
      }
      if (best === null) continue;
      observations.push({
        placeId: place.placeId,
        found: true,
        value: best.level,
        record: best.record,
        match: 'tag',
        matchScore: null,
      });
    }

    return Promise.resolve({ period: request.day, snapshot: null, observations });
  }
}

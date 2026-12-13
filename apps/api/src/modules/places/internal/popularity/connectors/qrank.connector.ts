import { z } from 'zod';

import type { SnapshotFetch, SourceSnapshots } from '../../sources/source-snapshots.ts';
import type {
  ObserveRequest,
  PopularityObservation,
  PopularitySource,
  SourceReading,
} from '../popularity-source.ts';
import type { QRankReader } from './qrank-file.ts';
import type { WikimediaClient } from './wikimedia-client.ts';

/** Where the open file of QRank is published. */
export const qrankOptionsSchema = z.strictObject({ address: z.url() });

/**
 * QRank (ADR-0015, point 7; ADR-0011, point 10): the views of a Place's
 * Wikidata item across the Wikimedia projects over the last 52 weeks, from
 * one open file (CC0). The file is fetched into the private bucket under its
 * hash, with a snapshot record; when its `Last-Modified` day is the day of the
 * latest snapshot, nothing is downloaded. Its value per item is an
 * observation of attention, made a percentile by the composite.
 *
 * A Place whose item the file lacks was looked for and not found: it counts as
 * the least popular where the configuration says QRank covers the Place, and
 * as unknown elsewhere. A Place with no item is unknown to it.
 */
export class QRankConnector implements PopularitySource {
  readonly sourceId = 'qrank';
  readonly family = 'attention';
  readonly reach = 'places-with-a-wikidata-item';
  readonly missing = 'least-popular-where-covered';
  readonly licence = 'open';
  readonly licenceName = 'CC0-1.0';

  constructor(
    private readonly client: WikimediaClient,
    private readonly snapshots: SourceSnapshots,
    private readonly reader: QRankReader,
  ) {}

  async observe(request: ObserveRequest): Promise<SourceReading> {
    const options = qrankOptionsSchema.parse(request.options);
    const linked = request.places.filter((place) => place.wikidataItem !== null);
    // A city whose Places name no item asks the Source for nothing.
    if (linked.length === 0) return { period: request.day, snapshot: null, observations: [] };

    const day = await this.client.lastModified(this.sourceId, options.address).catch(() => null);
    const fetch: SnapshotFetch = {
      sourceId: this.sourceId,
      address: options.address,
      mediaType: 'application/gzip',
      extension: 'csv.gz',
      licence: 'open',
      ...(day === null ? {} : { upstream: { date: day } }),
    };
    const snapshot = await this.snapshots.fetch(fetch);
    const path = await this.snapshots.localFile(snapshot);
    const views = await this.reader.viewsOf(
      path,
      linked.map((place) => place.wikidataItem ?? ''),
    );

    const observations: PopularityObservation[] = linked.map((place) => {
      const item = place.wikidataItem ?? '';
      const count = views.get(item);
      return {
        placeId: place.placeId,
        found: count !== undefined,
        value: count ?? null,
        record: item,
        match: 'link',
        matchScore: null,
      };
    });

    // The file's window of 52 weeks ends on the day it was built.
    return { period: snapshot.upstreamDate ?? request.day, snapshot, observations };
  }
}

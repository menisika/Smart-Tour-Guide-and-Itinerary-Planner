import type { Provider } from '@nestjs/common';

import { SOURCE_CLIENT, type SourceClient } from '../sources/source-client.ts';
import { SOURCE_SNAPSHOTS, type SourceSnapshots } from '../sources/source-snapshots.ts';
import { ArticleLanguagesConnector } from './connectors/article-languages.connector.ts';
import { HeritageConnector } from './connectors/heritage.connector.ts';
import { OsmTagsConnector } from './connectors/osm-tags.connector.ts';
import { DuckDbQRankReader, QRANK_READER, type QRankReader } from './connectors/qrank-file.ts';
import { QRankConnector } from './connectors/qrank.connector.ts';
import { WIKIMEDIA_CLIENT, WikimediaClient } from './connectors/wikimedia-client.ts';
import { WikivoyageConnector } from './connectors/wikivoyage.connector.ts';
import { POPULARITY_PLACES, SqlPopularityPlaces } from './popularity-places.ts';
import { POPULARITY_SOURCES, type PopularitySource } from './popularity-source.ts';
import { POPULARITY_STORE } from './popularity-store.ts';
import { POPULARITY_API } from './popularity.api.ts';
import { PopularityService } from './popularity.service.ts';
import { FilePopularityRecordings } from './recorded-popularity-file.ts';
import { POPULARITY_RECORDINGS } from './recorded-sources.ts';
import { SqlPopularityStore } from './sql-popularity-store.ts';

/** The open base: every connector this step builds, in no particular order. */
export function openBaseConnectors(
  client: WikimediaClient,
  snapshots: SourceSnapshots,
  qrank: QRankReader,
): PopularitySource[] {
  return [
    new QRankConnector(client, snapshots, qrank),
    new HeritageConnector(client, snapshots),
    new ArticleLanguagesConnector(client, snapshots),
    new WikivoyageConnector(client, snapshots),
    new OsmTagsConnector(),
  ];
}

/**
 * What popularity adds to the places module, for `places.module.ts` to spread
 * into its providers (S1.1-10). `SOURCE_SNAPSHOTS`, `SOURCE_CLIENT` and
 * `SOURCE_RUNS` are bound by the part of the module that keeps snapshots
 * (`internal/sources`); the database, the
 * unit of work and the configuration are global.
 *
 * A restricted Source is added to the list of `POPULARITY_SOURCES` and
 * switched on by a row of the configuration; nothing else changes.
 */
export const popularityProviders: Provider[] = [
  SqlPopularityStore,
  { provide: POPULARITY_STORE, useExisting: SqlPopularityStore },
  SqlPopularityPlaces,
  { provide: POPULARITY_PLACES, useExisting: SqlPopularityPlaces },
  { provide: QRANK_READER, useValue: new DuckDbQRankReader() },
  {
    // The interfaces of Wikimedia, through the client of every Source (`sources/source-client.ts`).
    provide: WIKIMEDIA_CLIENT,
    inject: [SOURCE_CLIENT],
    useFactory: (client: SourceClient) => new WikimediaClient(client),
  },
  {
    provide: POPULARITY_SOURCES,
    inject: [WIKIMEDIA_CLIENT, SOURCE_SNAPSHOTS, QRANK_READER],
    useFactory: openBaseConnectors,
  },
  FilePopularityRecordings,
  { provide: POPULARITY_RECORDINGS, useExisting: FilePopularityRecordings },
  PopularityService,
  { provide: POPULARITY_API, useExisting: PopularityService },
];

/** What of these the module offers to code outside it: the values, which the job of a city asks for. */
export const popularityExports = [POPULARITY_API];

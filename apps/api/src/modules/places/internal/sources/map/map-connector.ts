import type { LicenceClass } from '@promenade/contracts';

import type { CityFile } from '../city-file.ts';
import { type ExtractDatabaseSettings, withExtractDatabase } from '../extract-database.ts';
import { objectsInArea } from '../extract-seed.ts';
import {
  type ConnectorFetch,
  type FetchContext,
  OPEN_DATABASE_LICENCE,
  type SourceArea,
  type SourceConnector,
  type SourceLicence,
} from '../source-connector.ts';
import type { MapRecord } from '../source-records.ts';
import type { SourceSnapshots } from '../source-snapshots.ts';
import { mapRecordsOf } from './map-records.ts';

/** The media type of an extract in the format of the map: `.osm.pbf`. */
export const EXTRACT_MEDIA_TYPE = 'application/x-protobuf';

/**
 * What the map Source is read from, as data (`PLC-8`): the dated extract of
 * the country, and the languages and words its objects are read with. A city
 * file says it for a city (`mapSourceOfCity`).
 */
export interface MapSourceSettings {
  /** The Source of the extract: who publishes it, as the snapshots and the ledger name it. */
  readonly sourceId: string;
  readonly extract: {
    /** A dated file, so that the same settings read the same extract. */
    readonly address: string;
    /** Where the Source publishes its checksum, read before anything is downloaded. */
    readonly checksumAddress?: string;
    /** The day the extract is of, `YYYY-MM-DD`. */
    readonly upstreamDate: string;
    readonly licence: LicenceClass;
  };
  /** The languages names are read in, the local one first. */
  readonly languages: readonly string[];
  /** The words that make a named street an embankment, in lower case. */
  readonly embankmentWords: readonly string[];
}

/** The map Source as a city file names it: the extract the city is read from. */
export function mapSourceOfCity(city: CityFile): MapSourceSettings {
  return {
    sourceId: city.extract.sourceId,
    extract: {
      address: city.extract.address,
      ...(city.extract.checksumAddress === undefined
        ? {}
        : { checksumAddress: city.extract.checksumAddress }),
      upstreamDate: city.extract.upstreamDate,
      licence: city.extract.licence,
    },
    languages: city.languages,
    embankmentWords: city.embankmentWords,
  };
}

/**
 * The connector of the map (S1.3-03; ADR-0011, point 1; ADR-0031, point 16),
 * over the reading of S1.1-10: the dated extract of the country is fetched
 * once and kept whole in the private bucket — it is taken down upstream
 * within days, so it cannot be fetched again identically — and DuckDB reads
 * from it the objects of the area that are of a kind the base keeps. Each is
 * a record with the extract's date and full copy as its retrieval reference,
 * under the Open Database License.
 *
 * The extract it keeps is the one the city build reads its streets from
 * (`extract-streets.ts`): the graph and the matrix of a city are built from
 * the snapshot of the map Source.
 */
export class MapConnector implements SourceConnector<MapRecord> {
  readonly sourceId: string;
  readonly licence: SourceLicence;

  constructor(
    private readonly settings: MapSourceSettings,
    private readonly snapshots: Pick<SourceSnapshots, 'fetch' | 'localFile'>,
    private readonly database: () => Promise<ExtractDatabaseSettings>,
  ) {
    this.sourceId = settings.sourceId;
    this.licence = { ...OPEN_DATABASE_LICENCE, class: settings.extract.licence };
  }

  async fetch(
    area: SourceArea,
    context: FetchContext<MapRecord>,
  ): Promise<ConnectorFetch<MapRecord>> {
    const { extract } = this.settings;
    const kept = await this.snapshots.fetch({
      sourceId: this.sourceId,
      address: extract.address,
      mediaType: EXTRACT_MEDIA_TYPE,
      extension: 'osm.pbf',
      upstream: {
        ...(extract.checksumAddress === undefined
          ? {}
          : { checksumAddress: extract.checksumAddress }),
        date: extract.upstreamDate,
      },
      licence: extract.licence,
    });
    context.signal.throwIfAborted();

    const path = await this.snapshots.localFile(kept);
    const read = await withExtractDatabase(await this.database(), (database) =>
      objectsInArea(database, path, area.boundary, this.settings.embankmentWords),
    );
    const records = mapRecordsOf(read, {
      sourceId: this.sourceId,
      licence: this.licence,
      languages: this.settings.languages,
      embankmentWords: this.settings.embankmentWords,
      retrieval: {
        address: extract.address,
        snapshotId: kept.snapshotId,
        upstreamDate: kept.upstreamDate ?? extract.upstreamDate,
        revision: null,
        retrievedOn: kept.fetchedAt.toISOString().slice(0, 10),
      },
    });
    return {
      records,
      fullCopies: [kept],
      address: `derived:${kept.snapshotId}`,
      upstreamDate: kept.upstreamDate ?? extract.upstreamDate,
    };
  }
}

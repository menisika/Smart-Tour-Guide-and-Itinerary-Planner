import { Logger } from '@nestjs/common';
import type { City } from '@promenade/contracts';

import type { CityFile } from './city-file.ts';
import type { ExtractDatabaseSettings } from './extract-database.ts';
import { EXTRACT_ROLE } from './extract-streets.ts';
import { MapConnector, mapSourceOfCity } from './map/map-connector.ts';
import type { SourceRunLine } from './source-ledger.ts';
import type { MapRecord } from './source-records.ts';
import type { SourceRunOutcome, SourceRuns } from './source-runs.ts';
import type { SourceSnapshots } from './source-snapshots.ts';

export const FIXED_TOWN_SOURCES = Symbol('FixedTownSources');

/** What a gathering of the fixed town's map left behind. */
export interface FixedTownMapReport {
  readonly cityId: string;
  /** The line of the ledger the run wrote. */
  readonly line: SourceRunLine;
  /** The extract the town is built from now: the one just kept, or the one in force before. */
  readonly extractSnapshotId: string;
}

/** The fixed town's map Source failed, and no extract of an earlier run is in force. */
export class FixedTownMapUnavailableError extends Error {
  constructor(cityId: string, failure: string) {
    super(
      `The map Source of "${cityId}" could not be read, and the town records no extract of an earlier run: ${failure}`,
    );
    this.name = 'FixedTownMapUnavailableError';
  }
}

/** The job asked for the map of one city, and the configuration names the file of another. */
export class FixedTownFileMismatchError extends Error {
  constructor(cityId: string, fileCityId: string) {
    super(
      `The job asked for the map of "${cityId}", and FIXED_CITY_FILE is the file of "${fileCityId}".`,
    );
    this.name = 'FixedTownFileMismatchError';
  }
}

export interface FixedTownSourcesApi {
  /**
   * Runs the map Source of the fixed town over the town's boundary, from its
   * double, and records the extract it kept as the town's input: the build
   * reads the streets of its graph from it.
   */
  gatherMap(cityId: string): Promise<FixedTownMapReport>;
}

export interface FixedTownSourcesParts {
  /** The town's city file: the dated extract its map Source is read from. */
  readonly cityFile: () => Promise<CityFile>;
  /** Runs on the snapshots whose network is the town's recorded answers. */
  readonly runs: () => Promise<{
    readonly runs: Pick<SourceRuns, 'run'>;
    readonly snapshots: Pick<
      SourceSnapshots,
      'fetch' | 'localFile' | 'recordCityInput' | 'cityInputs'
    >;
  }>;
  readonly extractDatabase: () => Promise<ExtractDatabaseSettings>;
  readonly base: { findCity(cityId: string): Promise<City | null> };
}

/**
 * The Sources of the fixed town of the local environment (S1.3-03): the
 * town reaches no network, so its Sources are their doubles — the answers
 * recorded in `fixtures/sources` (`source-recordings.ts`) — and they run as
 * a real city's do, on the connector framework: a snapshot, a line of the
 * ledger, and the last snapshot in force when a Source fails (`NFR-11`).
 *
 * Today it gathers the map, whose extract feeds the town's pedestrian graph
 * and travel-time matrix; gathering and matching every Source of the town is
 * S1.3-04's.
 */
export class FixedTownSources implements FixedTownSourcesApi {
  private readonly logger = new Logger('fixed-town-sources');

  constructor(private readonly parts: FixedTownSourcesParts) {}

  async gatherMap(cityId: string): Promise<FixedTownMapReport> {
    const file = await this.parts.cityFile();
    if (file.cityId !== cityId) throw new FixedTownFileMismatchError(cityId, file.cityId);
    const city = await this.parts.base.findCity(cityId);
    if (city === null) {
      throw new Error(`The base holds no city "${cityId}": load its seed before its map.`);
    }

    const { runs, snapshots } = await this.parts.runs();
    const connector = new MapConnector(
      mapSourceOfCity(file),
      snapshots,
      this.parts.extractDatabase,
    );
    const outcome: SourceRunOutcome<MapRecord> = await runs.run(connector, {
      areaId: cityId,
      boundary: city.boundary,
    });

    if (outcome.state === 'succeeded') {
      const [extract] = outcome.fullCopies;
      if (extract === undefined) throw new Error('The map connector kept no extract.');
      await snapshots.recordCityInput(cityId, EXTRACT_ROLE, extract.snapshotId);
      return { cityId, line: outcome.line, extractSnapshotId: extract.snapshotId };
    }

    const recorded = (await snapshots.cityInputs(cityId)).find((one) => one.role === EXTRACT_ROLE);
    if (recorded === undefined) throw new FixedTownMapUnavailableError(cityId, outcome.failure);
    this.logger.warn(
      `The map Source of "${cityId}" failed; the extract ${recorded.snapshot.snapshotId} stays in force: ${outcome.failure}`,
    );
    return { cityId, line: outcome.line, extractSnapshotId: recorded.snapshot.snapshotId };
  }
}

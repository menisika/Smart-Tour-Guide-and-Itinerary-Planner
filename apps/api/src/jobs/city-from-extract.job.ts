import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { KeyPlacesReport } from '../modules/places/index.ts';
import type { BatchJob } from './batch-job.ts';
import { cityBuildLines, type CityBuildSummary } from './city-build.job.ts';

/** A snapshot of a Source, as the job prints it. */
interface SnapshotSummary {
  readonly snapshotId: string;
  readonly address: string;
  readonly upstreamDate: string | null;
  readonly kept: { readonly size: number } | null;
}

/** What the job prints of a run. */
export interface CityFromExtractSummary {
  readonly cityId: string;
  readonly extract: SnapshotSummary;
  readonly seed: SnapshotSummary;
  readonly map: SnapshotSummary;
  readonly read: {
    readonly placesByKind: Readonly<Record<string, number>>;
    readonly territories: number;
    readonly entrances: number;
    readonly areas: number;
    readonly unnamed: number;
    readonly workingBuildings: number;
    readonly repeats: number;
    readonly localNamesLost: number;
  };
  readonly loaded: boolean;
  /** The list of Key Places as seeded after popularity; `null` when it was not. */
  readonly keyPlaces: KeyPlacesReport | null;
  readonly popularity: {
    readonly runId: string;
    readonly configId: string;
    readonly placeCount: number;
    readonly sources: readonly {
      readonly sourceId: string;
      readonly state: string;
      readonly found: number;
      readonly failure: string | null;
    }[];
  };
  readonly build: CityBuildSummary;
  readonly phases: readonly { readonly phase: string; readonly milliseconds: number }[];
}

/**
 * What the job asks of the places module: make a city from the extract of its
 * country and publish its version. Written against this shape, not a class,
 * so that whoever registers the job says where the run comes from.
 */
export interface CityFromExtractRunner {
  buildFromExtract(request: {
    readonly cityId: string;
    readonly firstDay?: string;
    readonly now: Date;
  }): Promise<CityFromExtractSummary>;
}

const USAGE = 'Usage: job city-from-extract <city> [<first day of the horizon, YYYY-MM-DD>]';

/** The job was started without the city it is to make, or with more than it reads. */
export class CityFromExtractUsageError extends Error {
  constructor(problem: string) {
    super(`${problem} ${USAGE}`);
    this.name = 'CityFromExtractUsageError';
  }
}

/** Reads what follows the name of the job: the city, and optionally the first day of the horizon. */
export function cityFromExtractArguments(args: readonly string[]): {
  readonly cityId: string;
  readonly firstDay?: string;
} {
  const [cityId, firstDay, ...rest] = args;
  if (cityId === undefined || cityId === '') {
    throw new CityFromExtractUsageError('No city was named.');
  }
  if (rest.length > 0) {
    throw new CityFromExtractUsageError(
      `The job reads a city and a day, and was given ${args.length} values.`,
    );
  }
  return firstDay === undefined ? { cityId } : { cityId, firstDay };
}

const megabytes = (snapshot: SnapshotSummary): string =>
  snapshot.kept === null ? '' : `, ${(snapshot.kept.size / 1_000_000).toFixed(1)} MB`;

/** What a run did, one line per thing worth knowing; the second list is what needs a look. */
export function cityFromExtractLines(summary: CityFromExtractSummary): {
  readonly lines: string[];
  readonly warnings: string[];
} {
  const { read, popularity } = summary;
  const kinds = Object.entries(read.placesByKind)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([kind, count]) => `${count} ${kind}`)
    .join(', ');
  const sources = popularity.sources
    .map((source) => `${source.sourceId} ${source.state} (${source.found} found)`)
    .join(', ');
  const built = cityBuildLines(summary.build);

  const warnings: string[] = [];
  if (read.localNamesLost > 0) {
    warnings.push(
      `${read.localNamesLost} Places bear on the spot a name that none of the city's languages gives; it was left out`,
    );
  }
  for (const source of popularity.sources) {
    if (source.state === 'kept') {
      warnings.push(
        `Popularity: ${source.sourceId} failed and keeps its last run — ${source.failure ?? 'no reason given'}`,
      );
    }
  }

  return {
    lines: [
      `Extract ${summary.extract.snapshotId}${megabytes(summary.extract)}, of ${summary.extract.upstreamDate ?? 'an undated day'}`,
      `Seed ${summary.seed.snapshotId}${megabytes(summary.seed)}: ${kinds}; ${read.territories} Territories, ${read.entrances} Entrances, ${read.areas} areas; passed over ${read.unnamed} unnamed objects, ${read.workingBuildings} working buildings and ${read.repeats} repeats`,
      summary.loaded
        ? `Loaded "${summary.cityId}" into the base`
        : `The base holds "${summary.cityId}" from this seed already; nothing was loaded`,
      `Map cut from ${summary.map.address}`,
      `Popularity: run ${popularity.runId} under ${popularity.configId}, ${popularity.placeCount} Places valued${sources === '' ? '' : ` (${sources})`}`,
      ...(summary.keyPlaces === null ? [] : [keyPlacesLine(summary.keyPlaces)]),
      ...built.lines,
      `Took ${summary.phases.map((phase) => `${phase.phase} ${(phase.milliseconds / 1000).toFixed(1)} s`).join(', ')}`,
    ],
    warnings: [...warnings, ...built.warnings],
  };
}

/** What the seeding of the list of Key Places did, in one line. */
export function keyPlacesLine(report: KeyPlacesReport): string {
  const { views, heritage, curator } = report.onList;
  return `Key Places of "${report.cityId}": ${String(views + heritage + curator)} on the list — ${String(views)} by page views, ${String(heritage)} by heritage, ${String(curator)} added by a Curator; ${String(report.changed)} changed by the rule, ${String(report.keptForCurator)} left as a Curator decided`;
}

/**
 * The job `city-from-extract` (S1.1-10; ADR-0031, point 16): makes the city
 * whose file is `data/cities/<city>.json` from the extract of its country —
 * fetched once and kept in the private bucket, read with DuckDB into a seed
 * that is kept too, loaded, valued, built and published. Run again on the
 * same extract and file, it downloads nothing and publishes the same version.
 *
 *     job city-from-extract <city> [<first day of the horizon>]
 *
 * What it downloads, how much and how long it takes: `docs/development.md`.
 */
export function createCityFromExtractJob(parts: {
  readonly runnerOf: (app: INestApplicationContext) => CityFromExtractRunner;
  /** The clock, so that a test can fix the day the horizon starts on. */
  readonly now?: () => Date;
}): BatchJob {
  return {
    name: 'city-from-extract',
    description:
      'make a city from the extract of its country and publish its version: job city-from-extract <city> [<first day>]',

    async run(app, args) {
      const logger = new Logger('city-from-extract');
      const request = cityFromExtractArguments(args);

      const summary = await parts
        .runnerOf(app)
        .buildFromExtract({ ...request, now: (parts.now ?? (() => new Date()))() });
      const { lines, warnings } = cityFromExtractLines(summary);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);
    },
  };
}

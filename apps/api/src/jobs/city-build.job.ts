import { type INestApplicationContext, Logger } from '@nestjs/common';

import type { BatchJob } from './batch-job.ts';

/**
 * What the job asks of the places module: build the version of one city and
 * publish it. The job is written against this shape and not against a class,
 * so that whoever registers it says where the builder comes from.
 */
export interface CityBuilder {
  buildCity(request: {
    readonly cityId: string;
    readonly firstDay?: string;
    readonly now: Date;
  }): Promise<CityBuildSummary>;
}

/** What the job prints of a build. */
export interface CityBuildSummary {
  readonly manifest: {
    readonly cityId: string;
    readonly versionId: string;
    readonly placeCount: number;
    readonly horizon: { readonly firstDay: string; readonly days: number };
    readonly networks: readonly { readonly travelMode: string }[];
  };
  readonly outcome: 'published' | 'already-published';
  readonly placesInBase: number;
  readonly leftOut: readonly { readonly placeId: string; readonly reason: string }[];
  readonly unreachable: readonly {
    readonly travelMode: string;
    readonly placeIds: readonly string[];
  }[];
  /** How long each part of the build took, in its order. */
  readonly phases?: readonly { readonly phase: string; readonly milliseconds: number }[];
}

const USAGE = 'Usage: job city-build <city> [<first day of the horizon, YYYY-MM-DD>]';

/** The job was started without the city it is to build, or with more than it reads. */
export class CityBuildUsageError extends Error {
  constructor(problem: string) {
    super(`${problem} ${USAGE}`);
    this.name = 'CityBuildUsageError';
  }
}

/**
 * Reads what follows the name of the job on the command line: the city, and
 * optionally the first day of the horizon — left out, the build starts it on
 * the day it runs, as the city's calendar counts it.
 */
export function cityBuildArguments(args: readonly string[]): {
  readonly cityId: string;
  readonly firstDay?: string;
} {
  const [cityId, firstDay, ...rest] = args;
  if (cityId === undefined || cityId === '') {
    throw new CityBuildUsageError('No city was named.');
  }
  if (rest.length > 0) {
    throw new CityBuildUsageError(
      `The job reads a city and a day, and was given ${args.length} values.`,
    );
  }

  return firstDay === undefined ? { cityId } : { cityId, firstDay };
}

/** What a build did, one line per thing worth knowing; the second list is what needs a look. */
export function cityBuildLines(summary: CityBuildSummary): {
  readonly lines: string[];
  readonly warnings: string[];
} {
  const { manifest } = summary;
  const reasons = new Map<string, number>();
  for (const { reason } of summary.leftOut) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  const leftOut = [...reasons]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([reason, count]) => `${count} ${reason}`)
    .join(', ');

  return {
    lines: [
      summary.outcome === 'published'
        ? `City "${manifest.cityId}": published version ${manifest.versionId}`
        : `City "${manifest.cityId}": version ${manifest.versionId} was published already, nothing changed`,
      `Horizon: ${manifest.horizon.days} days from ${manifest.horizon.firstDay}`,
      `Places: ${manifest.placeCount} of ${summary.placesInBase} in the base` +
        (leftOut === '' ? '' : ` (left out: ${leftOut})`),
      `Networks: ${manifest.networks.map((network) => network.travelMode).join(', ')}`,
      ...(summary.phases === undefined || summary.phases.length === 0
        ? []
        : [
            `Build took ${summary.phases
              .map(({ phase, milliseconds }) => `${phase} ${(milliseconds / 1000).toFixed(1)} s`)
              .join(', ')}`,
          ]),
    ],
    warnings: summary.unreachable.map(
      ({ travelMode, placeIds }) =>
        `${placeIds.length} Places reach no other within the cut-off (${travelMode}): ${placeIds.join(', ')}`,
    ),
  };
}

/**
 * The job `city-build`: builds the version of one city from the base of
 * Places — the hours over the horizon, the routable Places, the network, the
 * map — and publishes it (ADR-0009, point 9; ADR-0010, point 4). It does one
 * city and exits; which city is its argument, never something it knows.
 *
 *     job city-build <city> [<first day of the horizon>]
 *
 * `builderOf` takes the builder from the application; `argumentsOf` gives
 * what follows the name of the job on the command line.
 */
export function createCityBuildJob(
  builderOf: (app: INestApplicationContext) => CityBuilder,
  argumentsOf: () => readonly string[] = () => process.argv.slice(4),
): BatchJob {
  return {
    name: 'city-build',
    description: 'build and publish the version of one city: job city-build <city> [<first day>]',

    async run(app) {
      const logger = new Logger('city-build');
      const request = cityBuildArguments(argumentsOf());

      const summary = await builderOf(app).buildCity({ ...request, now: new Date() });
      const { lines, warnings } = cityBuildLines(summary);
      for (const line of lines) logger.log(line);
      for (const warning of warnings) logger.warn(warning);
    },
  };
}

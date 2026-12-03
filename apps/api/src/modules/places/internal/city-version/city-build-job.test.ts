import { type INestApplicationContext, Logger } from '@nestjs/common';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  cityBuildArguments,
  type CityBuilder,
  cityBuildLines,
  type CityBuildSummary,
  CityBuildUsageError,
  createCityBuildJob,
} from '../../../../jobs/city-build.job.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { CityBuild, defaultCityBuildSettings } from './city-build.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { mapCutterDouble, networkBuilderDouble } from './testing/builders-double.ts';
import { inMemoryBase, inventedCity } from './testing/in-memory-base.ts';
import { placeOfBase } from './testing/places-of-base.ts';

/**
 * The job `city-build` (`apps/api/src/jobs/city-build.job.ts`). Its test
 * lives here, beside the build it starts, because it runs the job against
 * the real `CityBuild` over a base in memory.
 */

// The job takes its builder from the application; here it is handed one, and no application.
const noApp = {} as INestApplicationContext;

const summary: CityBuildSummary = {
  manifest: {
    cityId: 'city-a',
    versionId: 'version-1',
    placeCount: 24,
    horizon: { firstDay: '2031-01-06', days: 14 },
    networks: [{ travelMode: 'foot' }],
  },
  outcome: 'published',
  placesInBase: 28,
  leftOut: [
    { placeId: '5', reason: 'hidden' },
    { placeId: '20', reason: 'unnamed' },
    { placeId: '21', reason: 'unnamed' },
    { placeId: '6', reason: 'nested-and-manual' },
  ],
  unreachable: [],
};

beforeAll(() => {
  // What the job prints is compared as lines below; the output of the tests stays quiet.
  Logger.overrideLogger(false);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('what follows the name of the job on the command line', () => {
  it('is the city', () => {
    expect(cityBuildArguments(['city-a'])).toEqual({ cityId: 'city-a' });
  });

  it('is the city and the first day of the horizon', () => {
    expect(cityBuildArguments(['city-a', '2031-01-06'])).toEqual({
      cityId: 'city-a',
      firstDay: '2031-01-06',
    });
  });

  it('must name a city, and nothing beyond the day', () => {
    expect(() => cityBuildArguments([])).toThrow(CityBuildUsageError);
    expect(() => cityBuildArguments([''])).toThrow(CityBuildUsageError);
    expect(() => cityBuildArguments(['city-a', '2031-01-06', 'more'])).toThrow(
      /Usage: job city-build/,
    );
  });
});

describe('what the job prints of a build', () => {
  it('the version, the horizon, how many Places are in and why the others are not, the networks', () => {
    expect(cityBuildLines(summary)).toEqual({
      lines: [
        'City "city-a": published version version-1',
        'Horizon: 14 days from 2031-01-06',
        'Places: 24 of 28 in the base (left out: 1 hidden, 1 nested-and-manual, 2 unnamed)',
        'Networks: foot',
      ],
      warnings: [],
    });
  });

  it('that nothing changed, when the version was published already', () => {
    const { lines } = cityBuildLines({ ...summary, outcome: 'already-published', leftOut: [] });

    expect(lines[0]).toBe(
      'City "city-a": version version-1 was published already, nothing changed',
    );
    expect(lines[2]).toBe('Places: 24 of 28 in the base');
  });

  it('the Places that reach no other, as a warning: listed, never dropped in silence', () => {
    const { warnings } = cityBuildLines({
      ...summary,
      unreachable: [{ travelMode: 'foot', placeIds: ['12', '15'] }],
    });

    expect(warnings).toEqual(['2 Places reach no other within the cut-off (foot): 12, 15']);
  });
});

describe('the job city-build', () => {
  it('is started by its name', () => {
    expect(createCityBuildJob(() => ({ buildCity: () => Promise.resolve(summary) })).name).toBe(
      'city-build',
    );
  });

  it('builds the city it is given, from the day it is given, and takes the instant from the clock', async () => {
    vi.useFakeTimers({ now: new Date('2031-01-05T22:30:00Z') });
    const asked: Parameters<CityBuilder['buildCity']>[0][] = [];
    const job = createCityBuildJob(
      () => ({
        buildCity: (request) => {
          asked.push(request);
          return Promise.resolve(summary);
        },
      }),
      () => ['city-a', '2031-01-06'],
    );

    await job.run(noApp, []);

    expect(asked).toEqual([
      { cityId: 'city-a', firstDay: '2031-01-06', now: new Date('2031-01-05T22:30:00Z') },
    ]);
  });

  it('builds nothing when no city is named', async () => {
    let built = 0;
    const job = createCityBuildJob(
      () => ({
        buildCity: () => {
          built += 1;
          return Promise.resolve(summary);
        },
      }),
      () => [],
    );

    await expect(job.run(noApp, [])).rejects.toBeInstanceOf(CityBuildUsageError);
    expect(built).toBe(0);
  });

  it('lets a failed build fail the job', async () => {
    const job = createCityBuildJob(
      () => ({ buildCity: () => Promise.reject(new Error('the base is gone')) }),
      () => ['city-a'],
    );

    await expect(job.run(noApp, [])).rejects.toThrow('the base is gone');
  });

  it('publishes a city with the build of the places module behind it', async () => {
    const town = inMemoryBase();
    const files = new InMemoryObjectStore();
    town.putCity(inventedCity('city-a'));
    town.putPlace(placeOfBase('1', { cityId: 'city-a' }).place);
    const build = new CityBuild(
      town.base,
      town.territories,
      town.hours,
      town.unitOfWork,
      town.register,
      new CityVersionBlobs(files),
      networkBuilderDouble(files),
      mapCutterDouble(files),
      defaultCityBuildSettings,
      new FixedPopularity(),
      new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
    );

    // The build is a builder as the job writes it: this line is checked by the compiler.
    const builder: CityBuilder = build;
    vi.useFakeTimers({ now: new Date('2031-01-05T22:30:00Z') });
    await createCityBuildJob(
      () => builder,
      () => ['city-a'],
    ).run(noApp, []);

    const published = await town.register.publishedManifest('city-a');
    expect(published?.placeCount).toBe(1);
    // No day was given: the horizon starts on the day of the run in the city, three hours ahead.
    expect(published?.horizon.firstDay).toBe('2031-01-06');
  });
});

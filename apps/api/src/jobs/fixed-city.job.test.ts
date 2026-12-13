import type { INestApplicationContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { PopularityRunReport } from '../modules/places/index.ts';
import type { CityBuildSummary } from './city-build.job.ts';
import { createFixedCityJob, FixedCitySeedNotConfiguredError } from './fixed-city.job.ts';

const app = {} as INestApplicationContext;

const summary = (outcome: CityBuildSummary['outcome']): CityBuildSummary => ({
  manifest: {
    cityId: 'city-a',
    versionId: 'version-1',
    placeCount: 3,
    horizon: { firstDay: '2030-01-07', days: 14 },
    networks: [{ travelMode: 'foot' }],
  },
  outcome,
  placesInBase: 3,
  leftOut: [],
  unreachable: [],
});

const replayed = (cityId: string): PopularityRunReport => ({
  runId: 'run-1',
  cityId,
  configId: 'popularity-1',
  sources: [{ sourceId: 'source-a', state: 'fresh', found: 2, absent: 0, failure: null }],
  placeCount: 3,
});
const replay = () => ({
  replayCity: vi.fn((cityId: string) => Promise.resolve(replayed(cityId))),
});

describe('the job fixed-city', () => {
  it('loads the seed, composes the popularity it records, then builds the city it names, on the day of the clock', async () => {
    const order: string[] = [];
    const ensureLoaded = vi.fn((seedDir: string) => {
      order.push(`seed ${seedDir}`);
      return Promise.resolve({ cityId: 'city-a', loaded: true });
    });
    const replayCity = vi.fn((cityId: string, seedDir: string) => {
      order.push(`popularity ${cityId} ${seedDir}`);
      return Promise.resolve(replayed(cityId));
    });
    const buildCity = vi.fn((request: { cityId: string; now: Date }) => {
      order.push(`build ${request.cityId} ${request.now.toISOString()}`);
      return Promise.resolve(summary('published'));
    });
    const job = createFixedCityJob({
      seedDirOf: () => 'a/seed',
      seedOf: () => ({ ensureLoaded }),
      popularityOf: () => ({ replayCity }),
      builderOf: () => ({ buildCity }),
      now: () => new Date('2030-01-07T08:00:00Z'),
    });

    await job.run(app, []);

    expect(order).toEqual([
      'seed a/seed',
      'popularity city-a a/seed',
      'build city-a 2030-01-07T08:00:00.000Z',
    ]);
  });

  it('gathers the map of the town from its Source double before the build, when its Sources are configured', async () => {
    const order: string[] = [];
    const line = { state: 'succeeded', records: { fetched: 25 }, failure: null };
    const job = createFixedCityJob({
      seedDirOf: () => 'a/seed',
      seedOf: () => ({
        ensureLoaded: () => Promise.resolve({ cityId: 'city-a', loaded: false }),
      }),
      sourcesOf: () => ({
        gatherMap: (cityId: string) => {
          order.push(`map ${cityId}`);
          return Promise.resolve({
            cityId,
            line: line as never,
            extractSnapshotId: 'extracts/abc',
          });
        },
      }),
      popularityOf: () => ({
        replayCity: (cityId: string) => {
          order.push(`popularity ${cityId}`);
          return Promise.resolve(replayed(cityId));
        },
      }),
      builderOf: () => ({
        buildCity: (request: { cityId: string }) => {
          order.push(`build ${request.cityId}`);
          return Promise.resolve(summary('published'));
        },
      }),
    });

    await job.run(app, []);

    expect(order).toEqual(['map city-a', 'popularity city-a', 'build city-a']);
  });

  it('stops before the build when the town has neither its map nor an extract in force', async () => {
    const buildCity = vi.fn(() => Promise.resolve(summary('published')));
    const job = createFixedCityJob({
      seedDirOf: () => 'a/seed',
      seedOf: () => ({
        ensureLoaded: () => Promise.resolve({ cityId: 'city-a', loaded: true }),
      }),
      sourcesOf: () => ({
        gatherMap: () => Promise.reject(new Error('no extract is in force')),
      }),
      popularityOf: replay,
      builderOf: () => ({ buildCity }),
    });

    await expect(job.run(app, [])).rejects.toThrow('no extract is in force');
    expect(buildCity).not.toHaveBeenCalled();
  });

  it('builds again when the town is there already: a second run is no failure', async () => {
    const buildCity = vi.fn(() => Promise.resolve(summary('already-published')));
    const job = createFixedCityJob({
      seedDirOf: () => 'a/seed',
      seedOf: () => ({
        ensureLoaded: () => Promise.resolve({ cityId: 'city-a', loaded: false }),
      }),
      popularityOf: replay,
      builderOf: () => ({ buildCity }),
    });

    await expect(job.run(app, [])).resolves.toBeUndefined();
    expect(buildCity).toHaveBeenCalledTimes(1);
  });

  it('says which variable is missing when the configuration names no seed', async () => {
    const ensureLoaded = vi.fn();
    const job = createFixedCityJob({
      seedDirOf: () => null,
      seedOf: () => ({ ensureLoaded }),
      popularityOf: replay,
      builderOf: () => ({ buildCity: vi.fn() }),
    });

    await expect(job.run(app, [])).rejects.toBeInstanceOf(FixedCitySeedNotConfiguredError);
    expect(ensureLoaded).not.toHaveBeenCalled();
  });
});

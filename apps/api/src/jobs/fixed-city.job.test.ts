import type { INestApplicationContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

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

describe('the job fixed-city', () => {
  it('loads the seed, then builds the city the seed names, on the day of the clock', async () => {
    const order: string[] = [];
    const ensureLoaded = vi.fn((seedDir: string) => {
      order.push(`seed ${seedDir}`);
      return Promise.resolve({ cityId: 'city-a', loaded: true });
    });
    const buildCity = vi.fn((request: { cityId: string; now: Date }) => {
      order.push(`build ${request.cityId} ${request.now.toISOString()}`);
      return Promise.resolve(summary('published'));
    });
    const job = createFixedCityJob({
      seedDirOf: () => 'a/seed',
      seedOf: () => ({ ensureLoaded }),
      builderOf: () => ({ buildCity }),
      now: () => new Date('2030-01-07T08:00:00Z'),
    });

    await job.run(app, []);

    expect(order).toEqual(['seed a/seed', 'build city-a 2030-01-07T08:00:00.000Z']);
  });

  it('builds again when the town is there already: a second run is no failure', async () => {
    const buildCity = vi.fn(() => Promise.resolve(summary('already-published')));
    const job = createFixedCityJob({
      seedDirOf: () => 'a/seed',
      seedOf: () => ({
        ensureLoaded: () => Promise.resolve({ cityId: 'city-a', loaded: false }),
      }),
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
      builderOf: () => ({ buildCity: vi.fn() }),
    });

    await expect(job.run(app, [])).rejects.toBeInstanceOf(FixedCitySeedNotConfiguredError);
    expect(ensureLoaded).not.toHaveBeenCalled();
  });
});

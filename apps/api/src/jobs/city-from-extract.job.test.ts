import type { INestApplicationContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import {
  cityFromExtractArguments,
  cityFromExtractLines,
  type CityFromExtractSummary,
  CityFromExtractUsageError,
  createCityFromExtractJob,
} from './city-from-extract.job.ts';

const app = {} as INestApplicationContext;

const snapshot = (snapshotId: string, size: number | null) => ({
  snapshotId,
  address: `https://example.test/${snapshotId}`,
  upstreamDate: '2030-01-01',
  kept: size === null ? null : { size },
});

const summary = (changes: Partial<CityFromExtractSummary> = {}): CityFromExtractSummary => ({
  cityId: 'city-a',
  extract: snapshot('extracts/abc', 353_022_163),
  seed: snapshot('city-seeds/def', 2_400_000),
  map: snapshot('maps/2030-01-02', null),
  read: {
    placesByKind: { venue: 2, sight: 3 },
    territories: 1,
    entrances: 2,
    areas: 4,
    unnamed: 5,
    workingBuildings: 7,
    repeats: 2,
    localNamesLost: 0,
  },
  loaded: true,
  popularity: { runId: 'run-1', configId: 'open-base-1', placeCount: 5, sources: [] },
  keyPlaces: {
    cityId: 'city-a',
    onList: { views: 3, heritage: 1, curator: 0 },
    changed: 4,
    keptForCurator: 0,
  },
  build: {
    manifest: {
      cityId: 'city-a',
      versionId: 'version-1',
      placeCount: 5,
      horizon: { firstDay: '2030-01-07', days: 14 },
      networks: [{ travelMode: 'foot' }],
    },
    outcome: 'published',
    placesInBase: 5,
    leftOut: [],
    unreachable: [],
  },
  phases: [
    { phase: 'fetch', milliseconds: 1200 },
    { phase: 'build', milliseconds: 30_000 },
  ],
  ...changes,
});

describe('the job city-from-extract', () => {
  it('makes the city it is given, on the day of the clock, with the first day it is given', async () => {
    const buildFromExtract = vi.fn(() => Promise.resolve(summary()));
    const job = createCityFromExtractJob({
      runnerOf: () => ({ buildFromExtract }),
      now: () => new Date('2030-01-07T08:00:00Z'),
    });

    await job.run(app, ['city-a', '2030-01-08']);

    expect(job.name).toBe('city-from-extract');
    expect(buildFromExtract).toHaveBeenCalledWith({
      cityId: 'city-a',
      firstDay: '2030-01-08',
      now: new Date('2030-01-07T08:00:00Z'),
    });
  });

  it('refuses to start without a city, or with more than a city and a day', async () => {
    const buildFromExtract = vi.fn();
    const job = createCityFromExtractJob({ runnerOf: () => ({ buildFromExtract }) });

    await expect(job.run(app, [])).rejects.toBeInstanceOf(CityFromExtractUsageError);
    await expect(job.run(app, ['city-a', '2030-01-08', 'more'])).rejects.toThrow(
      /Usage: job city-from-extract <city>/,
    );
    expect(buildFromExtract).not.toHaveBeenCalled();
    expect(cityFromExtractArguments(['city-a'])).toEqual({ cityId: 'city-a' });
  });

  it('says what it fetched, read, loaded, valued and published, and how long each took', () => {
    const { lines, warnings } = cityFromExtractLines(summary());

    expect(lines).toEqual([
      'Extract extracts/abc, 353.0 MB, of 2030-01-01',
      'Seed city-seeds/def, 2.4 MB: 3 sight, 2 venue; 1 Territories, 2 Entrances, 4 areas; passed over 5 unnamed objects, 7 working buildings and 2 repeats',
      'Loaded "city-a" into the base',
      'Map cut from https://example.test/maps/2030-01-02',
      'Popularity: run run-1 under open-base-1, 5 Places valued',
      'Key Places of "city-a": 4 on the list — 3 by page views, 1 by heritage, 0 added by a Curator; 4 changed by the rule, 0 left as a Curator decided',
      'City "city-a": published version version-1',
      'Horizon: 14 days from 2030-01-07',
      'Places: 5 of 5 in the base',
      'Networks: foot',
      'Took fetch 1.2 s, build 30.0 s',
    ]);
    expect(warnings).toEqual([]);
  });

  it('warns of names it could not place, Sources that failed and Places that reach nothing', () => {
    const { lines, warnings } = cityFromExtractLines(
      summary({
        loaded: false,
        read: { ...summary().read, localNamesLost: 2 },
        popularity: {
          runId: 'run-2',
          configId: 'open-base-1',
          placeCount: 5,
          sources: [
            { sourceId: 'qrank', state: 'kept', found: 4, failure: 'timed out' },
            { sourceId: 'osm-tags', state: 'fresh', found: 5, failure: null },
          ],
        },
        build: {
          ...summary().build,
          outcome: 'already-published',
          unreachable: [{ travelMode: 'foot', placeIds: ['p-1'] }],
        },
      }),
    );

    expect(lines[2]).toBe('The base holds "city-a" from this seed already; nothing was loaded');
    expect(lines[4]).toBe(
      'Popularity: run run-2 under open-base-1, 5 Places valued (qrank kept (4 found), osm-tags fresh (5 found))',
    );
    expect(lines[6]).toBe(
      'City "city-a": version version-1 was published already, nothing changed',
    );
    expect(warnings).toEqual([
      "2 Places bear on the spot a name that none of the city's languages gives; it was left out",
      'Popularity: qrank failed and keeps its last run — timed out',
      '1 Places reach no other within the cut-off (foot): p-1',
    ]);
  });
});

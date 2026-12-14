import type { INestApplicationContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type {
  GatheringReport,
  GatherRequest,
  PlaceReferrers,
  PopularityRunReport,
} from '../modules/places/index.ts';
import type { CityBuildSummary } from './city-build.job.ts';
import {
  createFixedCityJob,
  FixedCityNotConfiguredError,
  FixedTownNotGatheredError,
  type FixedTownFiles,
} from './fixed-city.job.ts';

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

const gathered = (applied: boolean): GatheringReport => ({
  regionId: 'region-a',
  lines: [],
  applied,
  failures: applied ? [] : ['map-a: unreachable'],
  created: applied ? 3 : 0,
  adopted: 0,
  linked: applied ? 3 : 0,
  unnamed: 0,
  queued: 0,
  doubtfulElsewhere: 0,
  changes: { unchanged: 0, confirmed: 0, applied: 0, proposed: 0, kept: 0 },
  gone: 0,
  moved: 0,
  confirmed: 0,
  disagreements: 0,
  read: 'all',
  parentsChanged: 0,
  extractSnapshotId: applied ? 'map-a/extract' : null,
  placesHeld: applied ? 3 : 0,
});

const files: FixedTownFiles = {
  seedDir: 'a/seed',
  gatheringFile: 'a/gathering.json',
  recordings: 'a/recordings.json',
  decisions: 'a/decisions.json',
};
const nobody: PlaceReferrers = { referredPlaces: () => Promise.resolve(new Set()) };

function jobWith(options: {
  readonly files?: FixedTownFiles;
  readonly loaded?: boolean;
  readonly applied?: boolean;
  /** How many Places of the town the base holds after the gathering. */
  readonly held?: number;
  readonly order?: string[];
}) {
  const order = options.order ?? [];
  const gather = vi.fn((request: GatherRequest) => {
    order.push(`gather ${request.gatheringFile} ${request.recordings ?? 'network'}`);
    const report = gathered(options.applied ?? true);
    return Promise.resolve({ ...report, placesHeld: options.held ?? report.placesHeld });
  });
  const applyCuratorDecisions = vi.fn((file: string) => {
    order.push(`decisions ${file}`);
    return Promise.resolve({ written: 2, held: 0, unlinked: [] });
  });
  const buildCity = vi.fn((request: { cityId: string; now: Date }) => {
    order.push(`build ${request.cityId} ${request.now.toISOString()}`);
    return Promise.resolve(summary('published'));
  });
  const job = createFixedCityJob({
    filesOf: () => options.files ?? files,
    frameOf: () => ({
      ensureLoaded: (seedDir) => {
        order.push(`frame ${seedDir}`);
        return Promise.resolve({ cityId: 'city-a', loaded: options.loaded ?? true });
      },
    }),
    gathererOf: () => ({ gather, applyCuratorDecisions }),
    referrersOf: () => nobody,
    popularityOf: () => ({
      replayCity: (cityId: string, seedDir: string) => {
        order.push(`popularity ${cityId} ${seedDir}`);
        return Promise.resolve(replayed(cityId));
      },
    }),
    keyPlacesOf: () => ({
      seedKeyPlaces: (cityId: string) => {
        order.push(`key places ${cityId}`);
        return Promise.resolve({
          cityId,
          onList: { views: 5, heritage: 0, curator: 0 },
          changed: 5,
          keptForCurator: 0,
        });
      },
    }),
    builderOf: () => ({ buildCity }),
    photosOf: () => ({
      readPhotos: (request) => {
        order.push(`photos ${request.cityId} ${request.recordings ?? 'network'}`);
        return Promise.resolve({
          cityId: request.cityId,
          unknownItems: [],
          asked: 3,
          alreadyRead: 0,
          kept: 2,
          noImage: 0,
          refused: { 'CC BY-NC 2.0': 1 },
          noAuthor: 0,
          failed: [],
          stopped: null,
          requests: {},
        });
      },
    }),
    now: () => new Date('2030-01-07T08:00:00Z'),
  });
  return { job, gather, buildCity, order };
}

describe('the job fixed-city', () => {
  it('loads the frame, gathers the town from its doubles, writes its Curator’s decisions, composes its popularity, seeds its Key Places, builds it on the day of the clock, then reads its photographs from the doubles', async () => {
    const { job, gather, order } = jobWith({});

    await job.run(app, []);

    expect(order).toEqual([
      'frame a/seed',
      'gather a/gathering.json a/recordings.json',
      'decisions a/decisions.json',
      'popularity city-a a/seed',
      'key places city-a',
      'build city-a 2030-01-07T08:00:00.000Z',
      'photos city-a a/recordings.json',
    ]);
    // The Routes people keep are asked which Places they refer to.
    expect(gather.mock.calls[0]?.[0].referrers).toBe(nobody);
  });

  it('builds again over a town that is there already, its Sources failing: the base keeps what it holds', async () => {
    const { job, buildCity } = jobWith({ loaded: false, applied: false, held: 28 });

    await job.run(app, []);

    expect(buildCity).toHaveBeenCalledOnce();
  });

  it('stops before the build while its Sources have never been gathered: there is nothing to build', async () => {
    for (const loaded of [true, false]) {
      const { job, buildCity } = jobWith({ loaded, applied: false, held: 0 });

      await expect(job.run(app, [])).rejects.toThrow(FixedTownNotGatheredError);
      expect(buildCity).not.toHaveBeenCalled();
    }
  });

  it('says which variable is missing when the configuration names no file of the town', async () => {
    for (const [field, variable] of [
      ['seedDir', 'FIXED_CITY_SEED_DIR'],
      ['gatheringFile', 'FIXED_CITY_GATHERING'],
      ['recordings', 'FIXED_CITY_SOURCES'],
    ] as const) {
      const { job } = jobWith({ files: { ...files, [field]: null } });
      await expect(job.run(app, [])).rejects.toThrow(FixedCityNotConfiguredError);
      await expect(job.run(app, [])).rejects.toThrow(variable);
    }
  });

  it('writes no decisions when the configuration names none', async () => {
    const order: string[] = [];
    const { job } = jobWith({ files: { ...files, decisions: null }, order });

    await job.run(app, []);

    expect(order.some((step) => step.startsWith('decisions'))).toBe(false);
  });
});

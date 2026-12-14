import { describe, expect, it } from 'vitest';

import { IdempotentJobLauncher } from '../../../../ports/job-launcher/idempotent-job-launcher.ts';
import { InMemoryLaunchRecords } from '../../../../ports/job-launcher/testing/in-memory-launch-records.ts';
import { RecordingJobExecutor } from '../../../../ports/job-launcher/testing/recording-job-executor.ts';
import {
  type FreshnessCheck,
  type KeyPlacesApi,
  type PlaceReferrers,
  UnknownFreshnessCheckError,
} from '../../places.api.ts';
import type { GatheringReport } from '../gathering/places-gathering.ts';
import type { GatherRequest } from '../gathering/places-gathering.service.ts';
import type { PopularityApi, PopularityRunReport } from '../popularity/popularity.api.ts';
import type { FreshnessCheckStore } from './freshness-check-store.ts';
import { FreshnessChecks, type FreshnessChecksParts } from './freshness-checks.service.ts';

const NOW = new Date('2030-01-07T10:05:00Z');
const NOBODY: PlaceReferrers = { referredPlaces: () => Promise.resolve(new Set()) };

/** What the checks were made to do, in order. */
interface World {
  readonly checks: FreshnessChecks;
  readonly asked: string[];
  readonly ran: { checkId: string; state: string; failure?: string }[];
  readonly executions: RecordingJobExecutor;
}

function report(overrides: Partial<GatheringReport> = {}): GatheringReport {
  return {
    regionId: 'country-a',
    lines: [],
    applied: true,
    failures: [],
    created: 0,
    adopted: 0,
    linked: 0,
    unnamed: 0,
    queued: 0,
    doubtfulElsewhere: 0,
    changes: { unchanged: 0, confirmed: 0, applied: 2, proposed: 1, kept: 0 },
    parentsChanged: 0,
    gone: 1,
    moved: 0,
    confirmed: 0,
    disagreements: 0,
    read: 'map',
    extractSnapshotId: null,
    placesHeld: 10,
    ...overrides,
  };
}

function world(
  options: {
    readonly gathered?: GatheringReport;
    readonly failingCity?: string;
  } = {},
): World {
  const asked: string[] = [];
  const ran: World['ran'] = [];
  const store = {
    all: () => Promise.resolve([] as FreshnessCheck[]),
    ran: (checkId: string, outcome: { state: string; failure?: string }) => {
      ran.push({ checkId, ...outcome });
      return Promise.resolve();
    },
  } as unknown as FreshnessCheckStore;
  const run = (cityId: string): PopularityRunReport => ({
    runId: '1',
    cityId,
    configId: 'open-base-1',
    sources: [],
    placeCount: 3,
  });
  const popularity: Pick<PopularityApi, 'refreshCity' | 'replayCity'> = {
    refreshCity: (cityId) => {
      asked.push(`refresh ${cityId}`);
      return cityId === options.failingCity
        ? Promise.reject(new Error('every Source failed'))
        : Promise.resolve(run(cityId));
    },
    replayCity: (cityId, seedDir) => {
      asked.push(`replay ${cityId} ${seedDir}`);
      return Promise.resolve(run(cityId));
    },
  };
  const keyPlaces: KeyPlacesApi = {
    seedKeyPlaces: (cityId) => {
      asked.push(`key places ${cityId}`);
      return Promise.resolve({
        cityId,
        onList: { views: 0, heritage: 0, curator: 0 },
        changed: 0,
        keptForCurator: 0,
      });
    },
  };
  const executions = new RecordingJobExecutor();
  const parts: FreshnessChecksParts = {
    store,
    gathering: {
      gather: (request: GatherRequest) => {
        asked.push(
          `gather ${request.gatheringFile} ${request.read ?? 'all'} ${String(request.now?.toISOString())}`,
        );
        return Promise.resolve(options.gathered ?? report());
      },
    },
    popularity,
    keyPlaces,
    countries: () => [{ gatheringFile: 'country-a.json', recordings: null }],
    publishedCities: () => Promise.resolve(['town', 'city-b']),
    recordedPopularity: () => Promise.resolve({ cityId: 'town', seedDir: 'seed-of-the-town' }),
    launcher: new IdempotentJobLauncher(new InMemoryLaunchRecords(), executions, () =>
      NOW.getTime(),
    ),
    website: {
      start: (runKey: string, now: Date) => {
        asked.push(`website ${runKey} ${now.toISOString()}`);
        return Promise.resolve({
          workflowId: `places.website-check@${runKey}`,
          launch: { launchId: `launch-of-${runKey}`, launched: true },
        });
      },
    },
  };
  return { checks: new FreshnessChecks(parts), asked, ran, executions };
}

describe('the Freshness Checks (S1.3-07)', () => {
  it('reads one Source over each country for the map and Wikidata, with the clock of the run', async () => {
    const given = world();

    const map = await given.checks.run('map', NOBODY, NOW);
    const wikidata = await given.checks.run('wikidata', NOBODY, NOW);

    expect(given.asked).toEqual([
      'gather country-a.json map 2030-01-07T10:05:00.000Z',
      'gather country-a.json wikidata 2030-01-07T10:05:00.000Z',
    ]);
    expect(map.outcome).toBe('succeeded');
    expect(wikidata.outcome).toBe('succeeded');
    expect(given.ran.map((one) => `${one.checkId} ${one.state}`)).toEqual([
      'map succeeded',
      'wikidata succeeded',
    ]);
  });

  it('fails a check whose Source did not answer, and says so on its row', async () => {
    const given = world({
      gathered: report({ applied: false, failures: ['map: the Source did not answer'] }),
    });

    const done = await given.checks.run('map', NOBODY, NOW);

    expect(done).toMatchObject({ outcome: 'failed', failures: ['map: the Source did not answer'] });
    expect(given.ran).toEqual([
      { checkId: 'map', state: 'failed', failure: 'map: the Source did not answer' },
    ]);
  });

  it('composes the popularity of every published city — the town recorded beside its seed replayed, reaching no network — and seeds its Key Places', async () => {
    const given = world({ failingCity: 'city-b' });

    const done = await given.checks.run('popularity', NOBODY, NOW);

    expect(given.asked).toEqual([
      'replay town seed-of-the-town',
      'key places town',
      'refresh city-b',
    ]);
    expect(done.outcome).toBe('failed');
    expect(done.failures).toEqual(['city-b: every Source failed']);
  });

  it('starts a check by hand through the JobLauncher port, once a minute however often it is asked', async () => {
    const given = world();

    const first = await given.checks.startByHand('wikidata', NOW);
    const again = await given.checks.startByHand('wikidata', new Date(NOW.getTime() + 20_000));

    expect(first.launched).toBe(true);
    expect(again).toEqual({ launchId: first.launchId, launched: false });
    expect(given.executions.started.map((one) => one.target)).toEqual([
      { kind: 'job', name: 'freshness-check', args: ['wikidata'] },
    ]);
  });

  it('starts the website check as a durable workflow: from its job by the hour, by hand at once from the API', async () => {
    const given = world();

    const done = await given.checks.run('website', NOBODY, NOW);
    const byHand = await given.checks.startByHand('website', NOW);

    expect(given.asked).toEqual([
      'website tick@2030-01-07T10 2030-01-07T10:05:00.000Z',
      'website by-hand@2030-01-07T10:05 2030-01-07T10:05:00.000Z',
    ]);
    expect(done).toMatchObject({ checkId: 'website', outcome: 'succeeded' });
    expect(byHand).toEqual({ launchId: 'launch-of-by-hand@2030-01-07T10:05', launched: true });
    // No job is launched for it: the worker is, by the starter of workflows.
    expect(given.executions.started).toEqual([]);
  });

  it('knows no check the table does not hold', async () => {
    const given = world();

    await expect(given.checks.run('heritage', NOBODY, NOW)).rejects.toThrow(
      UnknownFreshnessCheckError,
    );
    await expect(given.checks.startByHand('heritage', NOW)).rejects.toThrow(
      UnknownFreshnessCheckError,
    );
  });
});

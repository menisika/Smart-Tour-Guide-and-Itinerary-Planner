import type { City, Place, Region } from '@promenade/contracts';
import { consoleFreshnessChecksSchema, consoleSourcesSchema } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import type { FreshnessCheck } from '../../places.api.ts';
import type { ReadGathering } from '../gathering/gathering-files.ts';
import type { DoubtfulMatch } from '../gathering/sql-gathering-store.ts';
import type { LedgerLine, SourcesTabReads, WebsiteRun } from './sources-tab-reads.ts';
import { regionChain, regionTree, SourcesTab } from './sources-tab.service.ts';

const NOW = new Date('2030-03-01T12:00:00Z');
const DAY = 86_400_000;

const regions: Region[] = [
  {
    regionId: 'country-x',
    parentRegionId: null,
    names: [
      { locale: 'en', name: 'Country X' },
      { locale: 'xx', name: 'Land Iks' },
    ],
  },
  { regionId: 'province-x1', parentRegionId: 'country-x' },
  { regionId: 'province-x2', parentRegionId: 'country-x' },
  { regionId: 'county-x11', parentRegionId: 'province-x1' },
];

const city = { cityId: 'city-x', regionId: 'province-x1' } as City;

const gathering = {
  file: {
    regionId: 'country-x',
    extract: { sourceId: 'map-source' },
    wikidata: { sourceId: 'items-source' },
  },
} as unknown as ReadGathering;

function line(sourceId: string, overrides: Partial<LedgerLine> = {}): LedgerLine {
  return {
    runId: '7',
    sourceId,
    areaId: 'country-x',
    licence: 'Licence-1.0',
    state: 'succeeded',
    finishedAt: new Date('2030-02-20T10:00:00Z'),
    fetched: 800,
    matched: 600,
    unmatched: 200,
    unanswered: 0,
    ...overrides,
  };
}

function check(checkId: string, overrides: Partial<FreshnessCheck> = {}): FreshnessCheck {
  return {
    checkId,
    everyDays: 7,
    enabled: true,
    nextRunAt: new Date('2030-03-05T00:00:00Z'),
    lastLaunchedAt: new Date('2030-02-26T00:00:00Z'),
    lastLaunchId: null,
    lastRunAt: new Date('2030-02-26T00:05:00Z'),
    lastOutcome: 'succeeded',
    lastFailure: null,
    ...overrides,
  };
}

interface Asked {
  coverage: unknown[];
  changesSince: Date[];
}

function tab(
  options: {
    readonly checks?: readonly FreshnessCheck[];
    readonly website?: WebsiteRun | null;
    readonly doubtful?: readonly DoubtfulMatch[];
    readonly changes?: number;
  } = {},
): { readonly tab: SourcesTab; readonly asked: Asked } {
  const asked: Asked = { coverage: [], changesSince: [] };
  const reads = {
    lastLines: (sourceIds: readonly string[], areaIds: readonly string[]) => {
      expect(areaIds).toEqual(['province-x1', 'country-x', 'city-x']);
      expect(sourceIds).toEqual(['map-source', 'items-source']);
      return Promise.resolve({
        last: new Map([
          ['map-source', line('map-source', { licence: 'ODbL-1.0', fetched: 44_641 })],
          [
            'items-source',
            line('items-source', {
              state: 'failed',
              fetched: null,
              matched: null,
              unanswered: 3,
              areaId: 'city-x',
            }),
          ],
        ]),
        lastSucceeded: new Map([
          ['map-source', line('map-source')],
          ['items-source', line('items-source', { fetched: 2514, matched: 1207, unmatched: 1316 })],
        ]),
      });
    },
    lastPopularityRun: () =>
      Promise.resolve({
        runId: 'r1',
        finishedAt: new Date('2030-02-24T00:00:00Z'),
        sources: [
          { sourceId: 'views', state: 'fresh' as const, found: 461 },
          { sourceId: 'paid-one', state: 'off' as const, found: 0 },
          { sourceId: 'guide', state: 'kept' as const, found: 40 },
        ],
      }),
    lastWebsiteRun: () => Promise.resolve(options.website ?? null),
    coverage: (where: unknown) => {
      asked.coverage.push(where);
      return Promise.resolve({ places: 10, unreviewed: 4 });
    },
    areasOfCity: () => Promise.resolve(['area-old', 'area-new']),
    decidedPairs: () => Promise.resolve(2),
    pairsQueuedAt: () =>
      Promise.resolve(new Map([['items-source Q1 41', new Date('2030-02-20T10:00:00Z')]])),
    linkedRecords: () => Promise.resolve(new Map([['41', 'node/7']])),
    changesOfSources: (_ids: readonly string[], since: Date) => {
      asked.changesSince.push(since);
      return Promise.resolve(options.changes ?? 0);
    },
    keyPlaceChanges: () => Promise.resolve(0),
    runsOfSources: () => Promise.resolve([]),
    popularityRuns: () => Promise.resolve([]),
    websiteRuns: () => Promise.resolve([]),
    placeExists: () => Promise.resolve(true),
  } as unknown as SourcesTabReads;
  const place = {
    placeId: '41',
    kindId: 'sight',
    names: [{ locale: 'xx', name: 'Tower', origin: 'source', local: true }],
    location: { latitude: 1.5, longitude: 2.5 },
  } as unknown as Place;
  return {
    asked,
    tab: new SourcesTab({
      reads,
      base: {
        findCity: (cityId) => Promise.resolve(cityId === 'city-x' ? city : null),
        listRegions: () => Promise.resolve(regions),
        namesOfCity: () => Promise.resolve([{ locale: 'en', name: 'City X' }]),
        placesWithIds: () => Promise.resolve([place]),
      },
      store: {
        doubtful: () => Promise.resolve(options.doubtful ?? []),
        decide: () => Promise.resolve(true),
      },
      checks: {
        all: () => Promise.resolve(options.checks ?? [check('map'), check('website')]),
        change: () => Promise.resolve(null),
      },
      countries: () => Promise.resolve([gathering]),
      popularityLicences: new Map([['views', 'CC0-1.0']]),
    }),
  };
}

describe('the regions above and below a region', () => {
  const byId = new Map(regions.map((region) => [region.regionId, region]));

  it('climbs from a region to its country', () => {
    expect(regionChain('county-x11', byId).map((region) => region.regionId)).toEqual([
      'county-x11',
      'province-x1',
      'country-x',
    ]);
  });

  it('takes a region with every region below it', () => {
    expect(regionTree('country-x', regions)).toEqual([
      'country-x',
      'province-x1',
      'province-x2',
      'county-x11',
    ]);
    expect(regionTree('province-x1', regions)).toEqual(['province-x1', 'county-x11']);
  });
});

describe('the Sources of a city, from the ledger of runs (S1.3-08; ADR-0030, points 10 and 11)', () => {
  it('names each Source with its role, its check, its licence, its last run and how it meets the Places', async () => {
    const { tab: sources } = tab({
      website: {
        runKey: 'k',
        at: new Date('2030-02-10T00:00:00Z'),
        readings: 11,
        read: 7,
        unanswered: 2,
      },
    });

    const found = await sources.sources('city-x');

    expect(consoleSourcesSchema.parse(found)).toEqual(found);
    expect(found?.sources).toEqual([
      {
        sourceId: 'map-source',
        role: 'map',
        checkId: 'map',
        licence: 'ODbL-1.0',
        scope: 'country',
        lastRun: {
          at: '2030-02-20T10:00:00.000Z',
          state: 'succeeded',
          records: 44_641,
          unanswered: 0,
        },
        matching: { kind: 'base' },
      },
      {
        sourceId: 'items-source',
        role: 'wikidata',
        checkId: 'wikidata',
        licence: 'Licence-1.0',
        scope: 'city',
        lastRun: { at: '2030-02-20T10:00:00.000Z', state: 'failed', records: null, unanswered: 3 },
        // 1207 of 2514 records of its last run that succeeded: 480 per mille, rounded down.
        matching: { kind: 'share', perMille: 480 },
      },
      {
        sourceId: 'views',
        role: 'popularity',
        checkId: 'popularity',
        licence: 'CC0-1.0',
        scope: 'city',
        lastRun: {
          at: '2030-02-24T00:00:00.000Z',
          state: 'succeeded',
          records: 461,
          unanswered: 0,
        },
        matching: { kind: 'by-link' },
      },
      {
        sourceId: 'guide',
        role: 'popularity',
        checkId: 'popularity',
        licence: null,
        scope: 'city',
        lastRun: { at: '2030-02-24T00:00:00.000Z', state: 'failed', records: null, unanswered: 0 },
        matching: { kind: 'by-link' },
      },
      {
        sourceId: 'website',
        role: 'websites',
        checkId: 'website',
        licence: null,
        scope: 'city',
        lastRun: { at: '2030-02-10T00:00:00.000Z', state: 'succeeded', records: 11, unanswered: 2 },
        matching: { kind: 'by-address' },
      },
    ]);
  });

  it('counts the Places of the country, of the city’s region and of the city, with the region names', async () => {
    const { tab: sources, asked } = tab();

    const found = await sources.sources('city-x');

    expect(found?.coverage).toEqual({
      country: {
        id: 'country-x',
        names: [
          { locale: 'en', name: 'Country X' },
          { locale: 'xx', name: 'Land Iks' },
        ],
        places: 10,
        unreviewed: 4,
      },
      region: { id: 'province-x1', names: [], places: 10, unreviewed: 4 },
      city: { id: 'city-x', names: [{ locale: 'en', name: 'City X' }], places: 10, unreviewed: 4 },
    });
    expect(asked.coverage).toEqual([
      { cityId: 'city-x' },
      { regionIds: ['country-x', 'province-x1', 'province-x2', 'county-x11'] },
      { regionIds: ['province-x1', 'county-x11'] },
    ]);
  });

  it('gives the open doubtful pairs of the city’s areas with where the record stands, and leaves the others', async () => {
    const pair = (areaId: string, recordId: string): DoubtfulMatch => ({
      sourceId: 'items-source',
      recordId,
      placeId: '41',
      areaId,
      score: 640,
      state: 'open',
      evidence: {
        recordNames: ['Tower of the square'],
        placeNames: ['Tower'],
        metres: 45.4,
        nameScore: 750,
        kindId: 'sight',
        classes: ['Q900000201'],
        recordLocation: { latitude: 1.5003, longitude: 2.5002 },
      },
    });
    const { tab: sources } = tab({
      doubtful: [pair('area-old', 'Q1'), pair('area-elsewhere', 'Q2')],
    });

    const found = await sources.sources('city-x');

    expect(found?.doubtful).toEqual({
      unlinked: 1316,
      decided: 2,
      pairs: [
        {
          sourceId: 'items-source',
          sourceRole: 'wikidata',
          recordId: 'Q1',
          record: {
            names: ['Tower of the square'],
            classes: ['Q900000201'],
            location: { latitude: 1.5003, longitude: 2.5002 },
          },
          place: {
            placeId: '41',
            kindId: 'sight',
            names: [{ locale: 'xx', name: 'Tower', origin: 'source', local: true }],
            location: { latitude: 1.5, longitude: 2.5 },
            mapRecord: 'node/7',
          },
          distanceMeters: 45,
          score: 640,
          nameScore: 750,
          areaId: 'area-old',
          createdAt: '2030-02-20T10:00:00.000Z',
        },
      ],
    });
  });

  it('does not know a city the base does not hold', async () => {
    expect(await tab().tab.sources('city-nowhere')).toBeNull();
  });

  it('leaves the websites out where the table has no website check', async () => {
    const found = await tab({ checks: [check('map')] }).tab.sources('city-x');
    expect(found?.sources.map((source) => source.role)).not.toContain('websites');
  });
});

describe('what each Freshness Check found (ADR-0031, point 15)', () => {
  it('is off when switched off, not run before its first run, else what it found in thirty days', async () => {
    const { tab: sources, asked } = tab({
      checks: [
        check('map'),
        check('wikidata', { enabled: false }),
        check('popularity'),
        check('website', { lastRunAt: null }),
        check('heritage'),
      ],
      changes: 324,
    });

    const found = await sources.freshnessChecks(NOW);

    expect(consoleFreshnessChecksSchema.parse(found)).toEqual(found);
    expect(found.checks.map((one) => [one.checkId, one.found])).toEqual([
      ['map', { kind: 'changes', count: 324 }],
      ['wikidata', { kind: 'off' }],
      ['popularity', { kind: 'nothing-new' }],
      ['website', { kind: 'not-run' }],
      ['heritage', { kind: 'nothing-new' }],
    ]);
    expect(asked.changesSince).toEqual([new Date(NOW.getTime() - 30 * DAY)]);
  });

  it('gives the website check the share of websites that answered its last reading', async () => {
    const { tab: sources } = tab({
      checks: [check('website')],
      website: { runKey: 'k', at: NOW, readings: 35, read: 22, unanswered: 8 },
    });

    expect((await sources.freshnessChecks(NOW)).checks[0]?.found).toEqual({
      kind: 'answering',
      // 22 of 35: 628 per mille, rounded down.
      perMille: 628,
    });
  });

  it('does not know the runs of a check the table does not hold', async () => {
    expect(await tab({ checks: [check('map')] }).tab.checkRuns('website')).toBeNull();
  });
});

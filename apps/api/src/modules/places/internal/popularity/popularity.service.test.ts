import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FaultyObjectStore } from '../../../../ports/object-store/testing/faulty-object-store.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import type { PopularityRecord } from '../sources/source-records.ts';
import { SourceRuns } from '../sources/source-runs.ts';
import type { SourceSnapshot } from '../sources/source-snapshots.ts';
import { InMemorySourceLedger } from '../sources/testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { POPULARITY_SCALE } from './composite.ts';
import { STARTING_POPULARITY_CONFIG } from './popularity-config.ts';
import type { PopularityPlace } from './popularity-source.ts';
import {
  PopularityService,
  PopularityUnavailableError,
  type PopularityRuntime,
} from './popularity.service.ts';
import { InMemoryPopularityPlaces, placeOf } from './testing/in-memory-popularity-places.ts';
import { InMemoryPopularityStore } from './testing/in-memory-popularity-store.ts';
import { openBaseDoubles, restrictedAttention, SourceDouble } from './testing/source-doubles.ts';

/** The value of a Place no Source knows under the starting configuration. */
const PRIOR_VALUE = Math.round(STARTING_POPULARITY_CONFIG.settings.prior * POPULARITY_SCALE);

const CITY = 'city-a';

const places: PopularityPlace[] = [
  placeOf('1', { tags: { wikidata: 'Q900000001' } }),
  placeOf('2', { tags: { wikidata: 'Q900000002' } }),
  placeOf('3', { tags: { tourism: 'attraction' } }),
  placeOf('4'),
  placeOf('5', { kindId: 'venue' }),
];

function snapshotOf(sourceId: string, hash: string): SourceSnapshot {
  return {
    snapshotId: `${sourceId}/${hash}`,
    sourceId,
    address: `https://source.invalid/${sourceId}`,
    upstreamDate: '2031-01-01',
    upstreamChecksum: null,
    kept: {
      sha256: hash.padEnd(64, '0'),
      bucket: 'private',
      key: `sources/${sourceId}/${hash}`,
      size: 1,
      mediaType: 'application/json',
    },
    licence: 'open',
    fetchedAt: new Date('2031-01-06T00:00:00Z'),
  };
}

/** A clock that moves a second each time it is read, and run identifiers in order. */
function runtime(): PopularityRuntime {
  let tick = 0;
  let run = 0;
  return {
    now: () => new Date(Date.UTC(2031, 0, 6, 8, 0, tick++)),
    newRunId: () => `00000000-0000-4000-8000-${String(++run).padStart(12, '0')}`,
  };
}

describe('PopularityService', () => {
  let store: InMemoryPopularityStore;
  let base: InMemoryPopularityPlaces;
  let doubles: ReturnType<typeof openBaseDoubles>;
  let service: PopularityService;

  let warnings: string[];

  beforeEach(() => {
    warnings = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });
    store = new InMemoryPopularityStore();
    base = new InMemoryPopularityPlaces().set(CITY, places);
    doubles = openBaseDoubles();
    doubles.qrank
      .answer({ '1': 900, '2': 'not-found' }, '2031-01-01')
      .keptIn(snapshotOf('qrank', 'a1'));
    doubles.heritage.answer({ '1': 3 }).keptIn(snapshotOf('wikidata-heritage', 'b1'));
    doubles.languages.answer({ '1': 12, '2': 0 }).keptIn(snapshotOf('wikidata-languages', 'c1'));
    doubles.wikivoyage.answer({ '3': 2 }).keptIn(snapshotOf('wikivoyage-listings', 'd1'));
    doubles.tags.answer({ '3': 2 });
    service = new PopularityService(store, base, Object.values(doubles), runtime());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes the starting configuration as the row in force at the first run', async () => {
    expect(await store.configInForce()).toBeNull();
    const report = await service.refreshCity(CITY);
    expect(report.configId).toBe(STARTING_POPULARITY_CONFIG.configId);
    expect(await store.configInForce()).toEqual(STARTING_POPULARITY_CONFIG);
  });

  it('observes every Source switched on, keeps what each said and gives every Place a value', async () => {
    const report = await service.refreshCity(CITY);

    expect(report.placeCount).toBe(places.length);
    expect(report.sources).toEqual([
      { sourceId: 'osm-tags', state: 'fresh', found: 1, absent: 0, failure: null },
      { sourceId: 'qrank', state: 'fresh', found: 1, absent: 1, failure: null },
      { sourceId: 'wikidata-heritage', state: 'fresh', found: 1, absent: 0, failure: null },
      { sourceId: 'wikidata-languages', state: 'fresh', found: 2, absent: 0, failure: null },
      { sourceId: 'wikivoyage-listings', state: 'fresh', found: 1, absent: 0, failure: null },
    ]);
    // Every Source was handed the Places of the city, its own options, the day and the names.
    for (const double of Object.values(doubles)) {
      expect(double.requests).toHaveLength(1);
      expect(double.requests[0]).toMatchObject({ cityId: CITY, places, day: '2031-01-06' });
      expect(double.requests[0]?.options).toEqual(
        STARTING_POPULARITY_CONFIG.settings.sources[double.sourceId]?.options,
      );
    }

    const city = await service.valuesOfCity(CITY);
    expect(city?.provenance).toEqual({
      configId: 'open-base-1',
      sources: [
        { sourceId: 'osm-tags', licence: 'open', snapshotId: null },
        { sourceId: 'qrank', licence: 'open', snapshotId: 'qrank/a1' },
        { sourceId: 'wikidata-heritage', licence: 'open', snapshotId: 'wikidata-heritage/b1' },
        { sourceId: 'wikidata-languages', licence: 'open', snapshotId: 'wikidata-languages/c1' },
        { sourceId: 'wikivoyage-listings', licence: 'open', snapshotId: 'wikivoyage-listings/d1' },
      ],
      restricted: false,
    });
    const values = city?.values ?? new Map<string, number>();
    expect([...values.keys()]).toEqual(['1', '2', '3', '4', '5']);
    // The Place seen most, of national heritage and in twelve languages, is first; a Place no
    // Source knows has the prior.
    expect(values.get('4')).toBe(PRIOR_VALUE);
    expect(values.get('5')).toBe(PRIOR_VALUE);
    expect(values.get('1')).toBeGreaterThan(values.get('3') ?? 0);
    expect(values.get('3')).toBeGreaterThan(values.get('4') ?? 0);
  });

  it('names the Places some Source knows, and leaves out those whose value is only the prior', async () => {
    await service.refreshCity(CITY);
    const city = await service.valuesOfCity(CITY);

    // Seen by QRank, or looked for by it where it covers the Place, or marked by a Source of
    // significance: known. Nothing at all: not known, whatever value the prior gives.
    expect([...(city?.known ?? [])].sort()).toEqual(['1', '2', '3']);
    expect(city?.values.get('4')).toBe(PRIOR_VALUE);
  });

  it('answers null for a city with no run', async () => {
    expect(await service.valuesOfCity('city-without-a-run')).toBeNull();
  });

  it('gives the same values for the same observations under the same configuration (NFR-2)', async () => {
    await service.refreshCity(CITY);
    const first = await service.valuesOfCity(CITY);
    await service.refreshCity(CITY);
    const second = await service.valuesOfCity(CITY);
    expect(second).toEqual(first);
  });

  it('asks no Source the configuration switches off, and names it off', async () => {
    await store.ensureConfig(STARTING_POPULARITY_CONFIG);
    const starting = STARTING_POPULARITY_CONFIG.settings;
    const qrank = starting.sources['qrank'];
    if (qrank === undefined) throw new Error('The starting values name QRank.');
    await store.adoptConfig({
      configId: 'without-qrank',
      note: 'a test',
      settings: { ...starting, sources: { ...starting.sources, qrank: { ...qrank, on: false } } },
    });

    const report = await service.refreshCity(CITY);
    expect(doubles.qrank.requests).toHaveLength(0);
    expect(report.sources.find((one) => one.sourceId === 'qrank')?.state).toBe('off');
    const city = await service.valuesOfCity(CITY);
    expect(city?.provenance.configId).toBe('without-qrank');
    expect(city?.provenance.sources.map((one) => one.sourceId)).not.toContain('qrank');
  });

  describe('when Sources fail (NFR-11)', () => {
    it('with every connector failing, the values of the last run stay in force', async () => {
      await service.refreshCity(CITY);
      const before = await service.valuesOfCity(CITY);

      for (const double of Object.values(doubles)) double.fail();
      const report = await service.refreshCity(CITY);

      expect(report.sources.map((one) => one.state)).toEqual([
        'kept',
        'kept',
        'kept',
        'kept',
        'kept',
      ]);
      expect(warnings).toContain('popularity.source-failed source=qrank: qrank is unavailable');
      expect(report.sources.every((one) => one.failure?.endsWith('is unavailable'))).toBe(true);
      // What they observed before is what they count now, with the snapshots it was read from.
      expect(report.sources.find((one) => one.sourceId === 'qrank')).toMatchObject({
        found: 1,
        absent: 1,
      });
      expect(await service.valuesOfCity(CITY)).toEqual(before);
    });

    it('a Source that fails keeps its last observations in the values', async () => {
      await service.refreshCity(CITY);
      const before = await service.valuesOfCity(CITY);

      doubles.qrank.fail('the file could not be fetched');
      // A new answer of the Source would change the values; it is not read.
      doubles.qrank.answer({ '1': 1, '2': 5000 }, '2031-02-01');
      const report = await service.refreshCity(CITY);

      expect(report.sources.find((one) => one.sourceId === 'qrank')).toEqual({
        sourceId: 'qrank',
        state: 'kept',
        found: 1,
        absent: 1,
        failure: 'the file could not be fetched',
      });
      const after = await service.valuesOfCity(CITY);
      expect(after?.values).toEqual(before?.values);
      expect(after?.provenance).toEqual(before?.provenance);

      // Once it answers again, its new reading counts.
      doubles.qrank.recover();
      await service.refreshCity(CITY);
      const recovered = await service.valuesOfCity(CITY);
      expect(recovered?.values.get('2')).toBeGreaterThan(before?.values.get('2') ?? 0);
    });

    it('a run in which nothing can be composed writes nothing and says why', async () => {
      for (const double of Object.values(doubles)) double.fail();
      await expect(service.refreshCity(CITY)).rejects.toBeInstanceOf(PopularityUnavailableError);
      expect(await service.valuesOfCity(CITY)).toBeNull();
    });

    it('a store that refuses the observations of a Source counts as that Source failing', async () => {
      await service.refreshCity(CITY);
      const before = await service.valuesOfCity(CITY);
      store.failNext.add('observations');
      const report = await service.refreshCity(CITY);
      // The first Source in order is the one whose write was refused.
      expect(report.sources[0]).toMatchObject({ sourceId: 'osm-tags', state: 'kept' });
      expect((await service.valuesOfCity(CITY))?.values).toEqual(before?.values);
    });
  });

  describe('a restricted Source', () => {
    let restricted: SourceDouble;

    beforeEach(async () => {
      restricted = new SourceDouble(restrictedAttention('place-reviews'), { '4': 300, '5': 40 });
      service = new PopularityService(
        store,
        base,
        [...Object.values(doubles), restricted],
        runtime(),
      );
      await store.ensureConfig(STARTING_POPULARITY_CONFIG);
      const starting = STARTING_POPULARITY_CONFIG.settings;
      await store.adoptConfig({
        configId: 'with-reviews',
        note: 'a test',
        settings: {
          ...starting,
          sources: {
            ...starting.sources,
            'place-reviews': { on: true, weight: 1, covers: null, markers: [], options: {} },
          },
        },
      });
    });

    it('is taken above the open base, kept apart and marks the values it took part in', async () => {
      await service.refreshCity(CITY);

      expect(store.kept('restricted').map((one) => one.sourceId)).toEqual([
        'place-reviews',
        'place-reviews',
      ]);
      expect(store.kept('open').some((one) => one.sourceId === 'place-reviews')).toBe(false);
      const city = await service.valuesOfCity(CITY);
      expect(city?.provenance.restricted).toBe(true);
      expect(city?.provenance.sources).toContainEqual({
        sourceId: 'place-reviews',
        licence: 'restricted',
        snapshotId: null,
      });
      // The open base runs beside it.
      expect(city?.provenance.sources.filter((one) => one.licence === 'open')).toHaveLength(5);
      expect(city?.values.get('4')).toBeGreaterThan(PRIOR_VALUE);
    });

    it('is removed Source by Source, and switched off leaves values without it', async () => {
      await service.refreshCity(CITY);
      expect(await store.removeRestrictedSource('place-reviews')).toBe(2);
      expect(store.kept('restricted')).toEqual([]);

      const settings = (await store.configInForce())?.settings;
      if (settings === undefined) throw new Error('A configuration is in force.');
      const reviews = settings.sources['place-reviews'];
      if (reviews === undefined) throw new Error('The configuration names the Source.');
      await store.adoptConfig({
        configId: 'reviews-off',
        note: 'a test',
        settings: {
          ...settings,
          sources: { ...settings.sources, 'place-reviews': { ...reviews, on: false } },
        },
      });
      await service.refreshCity(CITY);

      const city = await service.valuesOfCity(CITY);
      expect(city?.provenance.restricted).toBe(false);
      expect(city?.values.get('4')).toBe(PRIOR_VALUE);
    });
  });

  describe('on the connector framework of the Sources (S1.3-03)', () => {
    let ledger: InMemorySourceLedger;
    let objects: FaultyObjectStore;
    let snapshots: InMemorySourceSnapshots;
    let runs: SourceRuns;

    beforeEach(async () => {
      ledger = new InMemorySourceLedger();
      objects = new FaultyObjectStore(new InMemoryObjectStore());
      snapshots = new InMemorySourceSnapshots(
        await mkdtemp(join(tmpdir(), 'promenade-popularity-')),
        objects,
      );
      runs = new SourceRuns({ snapshots, ledger });
      service = new PopularityService(
        store,
        base,
        Object.values(doubles),
        runtime(),
        undefined,
        runs,
      );
    });

    it('writes one line and one snapshot of records for every Source, the city its area', async () => {
      await service.refreshCity(CITY);
      const lines = await ledger.lines();
      expect(
        lines.map((one) => [one.sourceId, one.areaId, one.licence.name, one.state]).sort(),
      ).toEqual([
        ['osm-tags', CITY, 'ODbL-1.0', 'succeeded'],
        ['qrank', CITY, 'CC0-1.0', 'succeeded'],
        ['wikidata-heritage', CITY, 'CC0-1.0', 'succeeded'],
        ['wikidata-languages', CITY, 'CC0-1.0', 'succeeded'],
        ['wikivoyage-listings', CITY, 'CC-BY-SA-4.0', 'succeeded'],
      ]);
      const qrank = lines.find((one) => one.sourceId === 'qrank');
      expect(qrank).toMatchObject({
        records: { fetched: 2, added: 2, altered: 0, removed: 0 },
        fullCopies: ['qrank/a1'],
      });
      // Even the Source that reads the base itself keeps what it said.
      const tags = await runs.inForce<PopularityRecord>('osm-tags', CITY);
      expect(tags?.records).toHaveLength(1);
      expect(tags?.records[0]).toMatchObject({
        type: 'popularity-observation',
        sourceId: 'osm-tags',
        recordId: 'place/3',
        licence: { name: 'ODbL-1.0', class: 'open' },
        retrieval: { address: 'derived:places-base', snapshotId: null, retrievedOn: '2031-01-06' },
        placeId: '3',
        value: 2,
      });
      const ranked = await runs.inForce<PopularityRecord>('qrank', CITY);
      expect(
        ranked?.records.map((one) => [one.recordId, one.found, one.retrieval.snapshotId]),
      ).toEqual([
        ['place/1', true, 'qrank/a1'],
        ['place/2', false, 'qrank/a1'],
      ]);
    });

    it('records a Source that fails, and keeps its last reading in force', async () => {
      await service.refreshCity(CITY);
      doubles.qrank.fail('qrank answered 503');
      const report = await service.refreshCity(CITY);
      expect(report.sources.find((one) => one.sourceId === 'qrank')).toMatchObject({
        state: 'kept',
        failure: 'qrank answered 503',
      });
      const [last] = await ledger.lines({ sourceId: 'qrank' });
      expect(last).toMatchObject({ state: 'failed', failure: 'qrank answered 503' });
      expect((await runs.inForce('qrank', CITY))?.records).toHaveLength(2);
    });

    it("keeps a Source's last reading when the object store fails during its run", async () => {
      await service.refreshCity(CITY);
      doubles.qrank.answer({ '1': 1200, '2': 40 }, '2031-02-01');
      objects.injectAll({ kind: 'fail' });
      const report = await service.refreshCity(CITY);
      objects.clear();
      expect(report.sources.every((one) => one.state === 'kept')).toBe(true);
      const lines = await ledger.lines({ limit: 5 });
      expect(lines.every((one) => one.state === 'failed')).toBe(true);
      // The values of the city are those of the readings kept, not of the one that could not be.
      const ranked = await runs.inForce<PopularityRecord>('qrank', CITY);
      expect(ranked?.records.map((one) => one.value)).toEqual([900, null]);
    });
  });
});

import { Logger } from '@nestjs/common';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { POPULARITY_SCALE } from './composite.ts';
import { OsmTagsConnector } from './connectors/osm-tags.connector.ts';
import { STARTING_POPULARITY_CONFIG } from './popularity-config.ts';
import { type PopularityPlace, sharedOfOneRun } from './popularity-source.ts';
import type { CityPopularity, PopularityRunReport } from './popularity.api.ts';
import { PopularityService } from './popularity.service.ts';
import { FilePopularityRecordings } from './recorded-popularity-file.ts';
import { UnusableRecordingError } from './recorded-sources.ts';
import { FIXED_TOWN_SEED_DIR, fixedTownPlaces } from './testing/fixed-town-recordings.ts';
import { InMemoryPopularityPlaces } from './testing/in-memory-popularity-places.ts';
import { InMemoryPopularityStore } from './testing/in-memory-popularity-store.ts';
import { openBaseDoubles } from './testing/source-doubles.ts';

/** The value of a Place no Source knows under the starting configuration. */
const PRIOR_VALUE = Math.round(STARTING_POPULARITY_CONFIG.settings.prior * POPULARITY_SCALE);

/**
 * The popularity of the fixed town, replayed from what its Sources are
 * recorded to say beside its seed (S1.1-11): its Places are judged on
 * something — well known, little known — and some on nothing at all. The same
 * replay against Postgres, followed by the build of its version, is in
 * `city-version/testing/city-version.suite.ts`.
 */
describe('the popularity of the fixed town, replayed from its recordings', () => {
  let places: readonly PopularityPlace[];
  let idOf: (key: string) => string;
  let doubles: ReturnType<typeof openBaseDoubles>;
  let report: PopularityRunReport;
  let city: CityPopularity | null;

  const valueOf = (key: string): number => city?.values.get(idOf(key)) ?? Number.NaN;

  beforeAll(async () => {
    const town = await fixedTownPlaces();
    places = town.places;
    idOf = town.idOf;
    doubles = openBaseDoubles();
    const service = new PopularityService(
      new InMemoryPopularityStore(),
      new InMemoryPopularityPlaces().set(town.cityId, town.places),
      Object.values(doubles),
      undefined,
      new FilePopularityRecordings(),
    );
    report = await service.replayCity(town.cityId, FIXED_TOWN_SEED_DIR);
    city = await service.valuesOfCity(town.cityId);
  });

  it('gives every Place of the town a value, under the starting configuration', () => {
    expect(report.configId).toBe(STARTING_POPULARITY_CONFIG.configId);
    expect(report.placeCount).toBe(places.length);
    expect([...(city?.values.keys() ?? [])].sort()).toEqual(
      places.map((place) => place.placeId).sort(),
    );
    expect(report.sources.every((source) => source.state === 'fresh')).toBe(true);
  });

  it('asks no Source anything: every reading is the recording', () => {
    for (const double of Object.values(doubles)) expect(double.requests).toEqual([]);
    expect(city?.provenance.sources.map((one) => one.snapshotId)).toEqual(
      city?.provenance.sources.map(() => null),
    );
  });

  it('knows the Places a Source speaks of, and nothing of the others', () => {
    const unknown = places
      .filter((place) => !(city?.known.has(place.placeId) ?? false))
      .map((place) => place.placeId);

    expect(unknown.sort()).toEqual(
      [
        'old-well',
        'arcade-mosaic',
        'memorial-plaque',
        'old-bathhouse',
        'tavern',
        'tea-room',
        'hotel',
        'hostel',
        'cinema',
      ]
        .map(idOf)
        .sort(),
    );
    for (const placeId of unknown) expect(city?.values.get(placeId)).toBe(PRIOR_VALUE);
  });

  it('ranks the well known above the prior and the little known below it', () => {
    expect(valueOf('town-hall')).toBeGreaterThan(valueOf('history-museum'));
    expect(valueOf('history-museum')).toBeGreaterThan(valueOf('clock-tower'));
    for (const key of ['town-hall', 'history-museum', 'botanical-garden', 'market-square']) {
      expect(valueOf(key), key).toBeGreaterThan(PRIOR_VALUE);
    }
    for (const key of ['sundial', 'viewpoint', 'rose-garden']) {
      expect(valueOf(key), key).toBeLessThan(PRIOR_VALUE);
    }
  });

  it('records of osm-tags what the connector itself reads from the tags of the seed', async () => {
    const options = STARTING_POPULARITY_CONFIG.settings.sources['osm-tags']?.options;
    const reading = await new OsmTagsConnector().observe({
      cityId: 'fixed-town',
      cityNames: [],
      places,
      options,
      day: '2030-01-06',
      shared: sharedOfOneRun(),
    });
    const recorded = (
      await new FilePopularityRecordings().read(FIXED_TOWN_SEED_DIR)
    ).recordings.find((one) => one.sourceId === 'osm-tags');

    expect(Object.fromEntries(reading.observations.map((one) => [one.placeId, one.value]))).toEqual(
      Object.fromEntries(
        Object.entries(recorded?.answers ?? {}).map(([key, value]) => [idOf(key), value]),
      ),
    );
  });
});

describe('a replay that cannot be made', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails for a seed with nothing recorded beside it, and for a service given no reader', async () => {
    const town = await fixedTownPlaces();
    const base = new InMemoryPopularityPlaces().set(town.cityId, town.places);
    const nothing = new PopularityService(
      new InMemoryPopularityStore(),
      base,
      Object.values(openBaseDoubles()),
      undefined,
      { read: () => Promise.resolve({ recordings: [], places: [] }) },
    );
    const noReader = new PopularityService(
      new InMemoryPopularityStore(),
      base,
      Object.values(openBaseDoubles()),
    );

    await expect(nothing.replayCity(town.cityId, FIXED_TOWN_SEED_DIR)).rejects.toThrow(
      UnusableRecordingError,
    );
    await expect(noReader.replayCity(town.cityId, FIXED_TOWN_SEED_DIR)).rejects.toThrow(
      /no reader of recordings/,
    );
  });

  it('says which Source has no recording, and composes the rest', async () => {
    const warnings: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });
    const town = await fixedTownPlaces();
    const all = await new FilePopularityRecordings().read(FIXED_TOWN_SEED_DIR);
    const service = new PopularityService(
      new InMemoryPopularityStore(),
      new InMemoryPopularityPlaces().set(town.cityId, town.places),
      Object.values(openBaseDoubles()),
      undefined,
      {
        read: () =>
          Promise.resolve({
            ...all,
            recordings: all.recordings.filter((one) => one.sourceId !== 'wikidata-heritage'),
          }),
      },
    );

    const report = await service.replayCity(town.cityId, FIXED_TOWN_SEED_DIR);

    expect(report.sources.find((one) => one.sourceId === 'wikidata-heritage')).toMatchObject({
      state: 'kept',
      failure: expect.stringMatching(/nothing is recorded of it/) as unknown,
    });
    expect(warnings.some((one) => one.includes('wikidata-heritage'))).toBe(true);
    expect(report.placeCount).toBe(town.places.length);
  });
});

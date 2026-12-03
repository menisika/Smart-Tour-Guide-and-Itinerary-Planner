import { join } from 'node:path';

import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import { PlacesBase } from '../src/modules/places/internal/base/places-base.ts';
import { HoursService } from '../src/modules/places/internal/hours/hours.service.ts';
import { STARTING_POPULARITY_CONFIG } from '../src/modules/places/internal/popularity/popularity-config.ts';
import { SqlPopularityPlaces } from '../src/modules/places/internal/popularity/popularity-places.ts';
import { PopularityService } from '../src/modules/places/internal/popularity/popularity.service.ts';
import { SqlPopularityStore } from '../src/modules/places/internal/popularity/sql-popularity-store.ts';
import {
  clearPopularity,
  recordSnapshotRow,
} from '../src/modules/places/internal/popularity/testing/popularity-tables.ts';
import { describePopularityStore } from '../src/modules/places/internal/popularity/testing/popularity-store.suite.ts';
import { openBaseDoubles } from '../src/modules/places/internal/popularity/testing/source-doubles.ts';
import { SeedLoader } from '../src/modules/places/internal/seed/seed-loader.ts';
import { Territories } from '../src/modules/places/internal/territories/territories.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

const townSeedDir = join(import.meta.dirname, '../fixtures/small-fixed-city/seed');
const SNAPSHOT = 'a-source/0001';

/**
 * Popularity against a real Postgres (S1.1-10): the store keeps the promises
 * of its suite in the tables of the `places` schema, the Places of a city are
 * read as a run sees them, and a run keeps its values when every Source fails
 * (`NFR-11`). The city is the fixed town, loaded from its seed.
 */
describe('popularity against a real database', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let database: Database;
  let unitOfWork: UnitOfWork;
  let cityId: string;
  let placeIds: readonly string[];

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    pool = new Pool({ connectionString: scratch.url, max: 4 });
    database = new Database(pool);
    unitOfWork = new UnitOfWork(pool);
    const base = new PlacesBase(database);
    const loader = new SeedLoader(base, new HoursService(database, new Territories(database)));
    const summary = await unitOfWork.run((tx) => loader.loadSeed(tx, townSeedDir));
    cityId = summary.cityId;
    placeIds = (await base.placesOfCity(cityId))
      .map((place) => place.placeId)
      .sort((a, b) => Number(a) - Number(b));
    await recordSnapshotRow(database, SNAPSHOT, 'a-source');
  });

  afterAll(async () => {
    await pool.end();
    await scratch.drop();
  });

  describePopularityStore(() => ({
    fresh: async () => {
      await clearPopularity(database);
      return new SqlPopularityStore(database, unitOfWork);
    },
    cityId,
    placeIds,
    snapshotId: SNAPSHOT,
  }));

  it('keeps a run whole or not at all', async () => {
    await clearPopularity(database);
    const store = new SqlPopularityStore(database, unitOfWork);
    const config = await store.ensureConfig(STARTING_POPULARITY_CONFIG);
    const run = {
      runId: '00000000-0000-4000-8000-00000000ffff',
      cityId,
      configId: config.configId,
      sources: [],
      restricted: false,
      startedAt: new Date('2031-01-06T03:00:00.000Z'),
      finishedAt: new Date('2031-01-06T03:00:01.000Z'),
    };
    const value = (placeId: string) => ({
      placeId,
      value: 1,
      attention: 0,
      significance: 0,
      parts: [],
    });
    // A Place the base does not hold: the values are refused, and so is the run.
    await expect(
      store.saveRun(run, [value(placeIds[0] ?? ''), value('999999999')]),
    ).rejects.toThrow();
    expect(await store.lastRun(cityId)).toBeNull();
  });

  it('takes the row another run put in force while it was writing its own', async () => {
    await clearPopularity(database);
    const store = new SqlPopularityStore(database, unitOfWork);
    // Another run has put its row in force and has not committed yet.
    const other = await pool.connect();
    try {
      await other.query('begin');
      await other.query(
        `insert into places.popularity_config (config_id, settings, in_force, note)
         values ('held-by-another-run', $1::jsonb, true, '')`,
        [JSON.stringify(STARTING_POPULARITY_CONFIG.settings)],
      );
      const ensured = store.ensureConfig({ ...STARTING_POPULARITY_CONFIG, configId: 'late' });
      await new Promise((resolve) => setTimeout(resolve, 300));
      await other.query('commit');
      expect((await ensured).configId).toBe('held-by-another-run');
    } finally {
      other.release();
    }
  });

  it('reads the Places of a city with their kinds, areas, tags, positions and names', async () => {
    const reader = new SqlPopularityPlaces(database);
    const places = await reader.placesOf(cityId);
    const held = await new PlacesBase(database).placesOfCity(cityId);

    expect(places.map((one) => one.placeId)).toEqual(placeIds);
    for (const place of places) {
      const same = held.find((one) => one.placeId === place.placeId);
      expect(place.kindId).toBe(same?.kindId);
      expect(place.tags).toEqual(same?.tags ?? {});
      expect(place.location.latitude).toBeCloseTo(same?.location.latitude ?? Number.NaN, 9);
      expect(place.location.longitude).toBeCloseTo(same?.location.longitude ?? Number.NaN, 9);
      expect([...place.names].sort()).toEqual((same?.names ?? []).map((one) => one.name).sort());
      expect([...place.areaIds]).toEqual([...place.areaIds].sort());
    }
    expect(places.some((one) => one.areaIds.length > 0)).toBe(true);
    expect(await reader.placesOf('no-such-city')).toEqual([]);
    const names = await reader.namesOf(cityId);
    expect(names).toEqual(await new PlacesBase(database).namesOfCity(cityId));
  });

  it('composes the values of the city, and keeps them when every Source fails', async () => {
    await clearPopularity(database);
    const doubles = openBaseDoubles();
    const [a = '', b = '', c = ''] = placeIds;
    doubles.qrank.answer({ [a]: 52_000, [b]: 800, [c]: 'not-found' }, '2030-12-30');
    doubles.tags.answer({ [b]: 2 });
    const service = new PopularityService(
      new SqlPopularityStore(database, unitOfWork),
      new SqlPopularityPlaces(database),
      Object.values(doubles),
    );

    const report = await service.refreshCity(cityId);
    const first = await service.valuesOfCity(cityId);
    expect(report.sources.every((one) => one.state === 'fresh')).toBe(true);
    expect(first?.values.size).toBe(placeIds.length);
    expect(first?.values.get(a)).toBeGreaterThan(first?.values.get(c) ?? Number.POSITIVE_INFINITY);

    for (const double of Object.values(doubles)) double.fail();
    const kept = await service.refreshCity(cityId);
    const second = await service.valuesOfCity(cityId);
    expect(kept.sources.map((one) => one.state)).toEqual(kept.sources.map(() => 'kept'));
    // A new run, of the same observations: the values and what they were composed from stay.
    expect(kept.runId).not.toBe(report.runId);
    expect(second?.provenance).toEqual(first?.provenance);
    expect(second?.values).toEqual(first?.values);
  });
});

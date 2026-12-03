import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../../../platform/database/index.ts';
import type { SeedSource } from '../../places.api.ts';
import { canonicalJsonBytes, sha256Hex } from '../city-version/canonical-json.ts';
import type { CityBuildReport, CityBuildRequest } from '../city-version/city-build.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import type { CityFile } from './city-file.ts';
import {
  CityFromExtract,
  CityLoadedFromAnotherSeedError,
  SEED_SOURCE_ID,
} from './city-from-extract.ts';
import type { ExtractDatabaseSettings } from './extract-database.ts';
import {
  expectedFixedTownSeed,
  fixedTownCityFile,
  fixedTownExtract,
  testExtractDatabaseSettings,
} from './testing/fixed-town-extract.ts';
import { InMemorySourceSnapshots } from './testing/in-memory-source-snapshots.ts';

/**
 * The run of `city-from-extract` on the small extract of an invented town,
 * with the base, the build and the network as doubles: what it fetches, what
 * it keeps, what it loads and records, and in which order. Against a real
 * Postgres and the real build, `testing/city-from-extract.suite.ts` shows the
 * same extract giving the same version.
 */
const tx = {} as Transaction;
const now = new Date('2030-01-07T08:00:00Z');

/** A base that holds what was loaded into it, and loads a city once. */
class SeedDouble {
  readonly loaded = new Map<string, string>();
  readonly calls: string[] = [];

  ensureSeedLoaded(_tx: Transaction, source: SeedSource) {
    if (typeof source === 'string') throw new Error('The run loads a seed it has read.');
    const [city] = source.seed.cities;
    if (city === undefined) throw new Error('The seed holds no city.');
    this.calls.push(source.origin);
    if (this.loaded.has(city.cityId))
      return Promise.resolve({ cityId: city.cityId, loaded: false });
    this.loaded.set(city.cityId, source.origin);
    return Promise.resolve({ cityId: city.cityId, loaded: true });
  }
}

/** A build that names in its version what it was asked and what the city records. */
function buildDouble(snapshots: InMemorySourceSnapshots, log: string[]) {
  const requests: CityBuildRequest[] = [];
  return {
    requests,
    async buildCity(request: CityBuildRequest): Promise<CityBuildReport> {
      log.push('build');
      requests.push(request);
      const inputs = (await snapshots.cityInputs(request.cityId)).map(
        ({ role, snapshot }) => `${role}=${snapshot.snapshotId}`,
      );
      const versionId = sha256Hex(
        canonicalJsonBytes({ request: request.firstDay ?? null, inputs }),
      ).slice(0, 16);
      return {
        manifest: { versionId, placeCount: 1 },
        outcome: 'published',
        placesInBase: 1,
        leftOut: [],
        unreachable: [],
        phases: [],
      } as unknown as CityBuildReport;
    },
  };
}

describe('the city from its extract', () => {
  let settings: ExtractDatabaseSettings;
  let city: CityFile;
  let snapshots: InMemorySourceSnapshots;
  let seed: SeedDouble;
  let popularity: FixedPopularity;
  let log: string[];
  let build: ReturnType<typeof buildDouble>;
  let run: CityFromExtract;

  beforeAll(async () => {
    settings = await testExtractDatabaseSettings();
  });

  beforeEach(async () => {
    city = fixedTownCityFile();
    snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-cache-')));
    snapshots.serve(city.extract.address, fixedTownExtract());
    seed = new SeedDouble();
    popularity = new FixedPopularity();
    log = [];
    build = buildDouble(snapshots, log);
    run = runOf(city);
  });

  function runOf(file: CityFile): CityFromExtract {
    return new CityFromExtract({
      cityFiles: { read: (cityId) => Promise.resolve({ ...file, cityId }) },
      snapshots,
      extractDatabase: () => Promise.resolve(settings),
      unitOfWork: {
        run: async (work) => {
          log.push('load');
          return work(tx);
        },
      },
      seed,
      popularity: {
        refreshCity: (cityId) => {
          log.push('popularity');
          return popularity.refreshCity(cityId);
        },
      },
      build,
    });
  }

  it('fetches the extract, keeps the seed it reads, loads it, records the inputs, then values and builds', async () => {
    const report = await run.buildFromExtract({ cityId: city.cityId, firstDay: '2030-01-07', now });

    expect(snapshots.downloads).toEqual([city.extract.address]);
    expect(report.extract.address).toBe(city.extract.address);
    expect(report.seed.sourceId).toBe(SEED_SOURCE_ID);
    expect(report.seed.address).toBe(`derived:${report.extract.snapshotId}`);
    expect(report.map).toMatchObject({
      snapshotId: `${city.map.sourceId}/${city.map.upstreamDate}`,
      address: city.map.address,
      kept: null,
    });
    expect(report.loaded).toBe(true);
    expect(log).toEqual(['load', 'popularity', 'build']);
    expect(popularity.refreshed).toEqual([city.cityId]);
    expect(build.requests).toEqual([{ cityId: city.cityId, firstDay: '2030-01-07', now }]);

    const inputs = await snapshots.cityInputs(city.cityId);
    expect(inputs.map(({ role, snapshot }) => [role, snapshot.snapshotId])).toEqual([
      ['extract', report.extract.snapshotId],
      ['map', report.map.snapshotId],
      ['seed', report.seed.snapshotId],
    ]);
  }, 60_000);

  it('keeps as the seed the bytes of the seed the town is expected to give', async () => {
    const report = await run.buildFromExtract({ cityId: city.cityId, now });

    const expected = canonicalJsonBytes(
      expectedFixedTownSeed() as Parameters<typeof canonicalJsonBytes>[0],
    );
    expect(report.seed.kept?.sha256).toBe(sha256Hex(expected));
    expect(report.read.territories).toBe(3);
  }, 60_000);

  it('gives the same seed, the same inputs and the same version, run again on the same extract', async () => {
    const first = await run.buildFromExtract({ cityId: city.cityId, firstDay: '2030-01-07', now });
    const again = await run.buildFromExtract({ cityId: city.cityId, firstDay: '2030-01-07', now });

    expect(again.loaded).toBe(false);
    expect(again.seed).toEqual(first.seed);
    expect(again.extract).toEqual(first.extract);
    expect(again.map).toEqual(first.map);
    expect(again.build.manifest.versionId).toBe(first.build.manifest.versionId);
  }, 60_000);

  it('refuses a city the base holds from another seed, and records nothing new', async () => {
    await run.buildFromExtract({ cityId: city.cityId, now });
    const before = await snapshots.cityInputs(city.cityId);

    const changed = runOf({ ...city, embankmentWords: [] });
    await expect(changed.buildFromExtract({ cityId: city.cityId, now })).rejects.toThrow(
      CityLoadedFromAnotherSeedError,
    );
    expect(await snapshots.cityInputs(city.cityId)).toEqual(before);
    expect(build.requests).toHaveLength(1);
  }, 60_000);

  it('refuses a city the base holds without having loaded it from an extract', async () => {
    seed.loaded.set(city.cityId, 'the files of a seed');

    await expect(run.buildFromExtract({ cityId: city.cityId, now })).rejects.toThrow(
      /loaded by other means than its extract/,
    );
    expect(await snapshots.cityInputs(city.cityId)).toEqual([]);
  }, 60_000);

  it('fetches nothing but the extract its file names, and asks no service for the map', async () => {
    await run.buildFromExtract({ cityId: city.cityId, now });
    await run.buildFromExtract({ cityId: city.cityId, now });

    expect(new Set(snapshots.downloads)).toEqual(new Set([city.extract.address]));
  }, 60_000);
});

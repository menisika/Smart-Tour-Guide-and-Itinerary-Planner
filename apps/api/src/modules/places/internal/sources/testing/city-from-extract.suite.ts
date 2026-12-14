import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Database, UnitOfWork } from '../../../../../platform/database/index.ts';
import type { ObjectStore } from '../../../../../ports/object-store/index.ts';
import { PlacesBase } from '../../base/places-base.ts';
import { PedestrianNetworkBuilder } from '../../city-build/graph/pedestrian-network-builder.ts';
import { CityBuild, defaultCityBuildSettings } from '../../city-version/city-build.ts';
import { CityVersionBlobs } from '../../city-version/city-version-blobs.ts';
import { CityVersionRegister } from '../../city-version/city-version-register.ts';
import { mapCutterDouble } from '../../city-version/testing/builders-double.ts';
import { HoursService } from '../../hours/hours.service.ts';
import { FixedPopularity } from '../../popularity/testing/fixed-popularity.ts';
import { SeedLoader } from '../../seed/seed-loader.ts';
import { Territories } from '../../territories/territories.ts';
import type { CityFile } from '../city-file.ts';
import {
  CityFromExtract,
  type CityFromExtractReport,
  CityLoadedFromAnotherSeedError,
} from '../city-from-extract.ts';
import type { ExtractDatabaseSettings } from '../extract-database.ts';
import { ExtractStreets } from '../extract-streets.ts';
import { SnapshotCache } from '../snapshot-cache.ts';
import { SourceSnapshotsStore } from '../source-snapshots-store.ts';
import {
  fixedTownCityFile,
  fixedTownExtract,
  testExtractDatabaseSettings,
} from './fixed-town-extract.ts';
import { ServedNetwork } from './served-network.ts';

/**
 * The city of a small extract of an invented town, made as the job
 * `city-from-extract` makes it — the extract fetched and kept, the seed read
 * and kept, loaded into a real Postgres, the streets read from the extract,
 * the version built and published — and made again from the same extract:
 * the same version (S1.1-10, "Done when"). `apps/api/integration/` runs it on
 * a database of its own (`pnpm test:integration`).
 *
 * The network is a double that serves the extract and its checksum; the map
 * is cut by a stand-in, and popularity is fixed: their own tests prove them.
 */
export interface CityFromExtractContext {
  readonly database: Database;
  readonly unitOfWork: UnitOfWork;
  /** The object store the files are kept in and the version is written to. */
  readonly objects: ObjectStore;
}

const firstDay = '2030-01-07';
const now = new Date('2030-01-07T08:00:00Z');

export function describeCityFromExtract(context: () => CityFromExtractContext): void {
  describe('a city made from the extract of its country', () => {
    let cacheDir: string;
    let settings: ExtractDatabaseSettings;
    let network: ServedNetwork;
    let city: CityFile;
    let runOf: (file: CityFile) => CityFromExtract;
    let first: CityFromExtractReport;
    let firstRequests: string[];

    beforeAll(async () => {
      const { database, unitOfWork, objects } = context();
      cacheDir = await mkdtemp(join(tmpdir(), 'promenade-city-from-extract-'));
      settings = await testExtractDatabaseSettings();
      city = fixedTownCityFile();
      const extract = fixedTownExtract();
      network = new ServedNetwork();
      network.serve(city.extract.address, extract);
      if (city.extract.checksumAddress !== undefined) {
        network.serve(
          city.extract.checksumAddress,
          `${createHash('md5').update(extract).digest('hex')}  extract.osm.pbf\n`,
        );
      }

      const snapshots = new SourceSnapshotsStore(
        database,
        objects,
        new SnapshotCache(cacheDir),
        { userAgent: 'promenade-tests/1' },
        network.get,
      );
      const base = new PlacesBase(database);
      const territories = new Territories(database);
      const hours = new HoursService(database, territories);
      const popularity = new FixedPopularity();
      const streets = new ExtractStreets(
        snapshots,
        {
          streetsOf: () => Promise.reject(new Error('The city records no extract.')),
          identityOf: () => Promise.reject(new Error('The city records no extract.')),
        },
        () => Promise.resolve(settings),
      );
      const build = new CityBuild(
        base,
        territories,
        hours,
        unitOfWork,
        new CityVersionRegister(database),
        new CityVersionBlobs(objects),
        new PedestrianNetworkBuilder(objects, streets),
        mapCutterDouble(objects),
        defaultCityBuildSettings,
        popularity,
        snapshots,
      );
      runOf = (file) =>
        new CityFromExtract({
          cityFiles: { read: () => Promise.resolve(file) },
          snapshots,
          extractDatabase: () => Promise.resolve(settings),
          unitOfWork,
          seed: new SeedLoader(base, hours),
          popularity,
          build,
        });

      first = await runOf(city).buildFromExtract({ cityId: city.cityId, firstDay, now });
      firstRequests = network.take();
    }, 120_000);

    afterAll(async () => {
      await rm(cacheDir, { recursive: true, force: true });
    });

    it('is loaded and published, its streets read from the extract it records', () => {
      expect(first.loaded).toBe(true);
      expect(first.build.outcome).toBe('published');
      expect(first.build.manifest.placeCount).toBeGreaterThan(0);
      expect(first.build.manifest.networks.map((one) => one.travelMode)).toContain('foot');
      expect(first.build.unreachable).toEqual([]);
    });

    it('names in its version the extract, the seed and the map it is made from, by hash', () => {
      expect(first.build.manifest.inputs).toEqual([
        {
          role: 'extract',
          sourceId: city.extract.sourceId,
          snapshotId: first.extract.snapshotId,
          sha256: first.extract.kept?.sha256,
        },
        {
          role: 'map',
          sourceId: city.map.sourceId,
          snapshotId: `${city.map.sourceId}/${city.map.upstreamDate}`,
          sha256: null,
        },
        {
          role: 'seed',
          sourceId: first.seed.sourceId,
          snapshotId: first.seed.snapshotId,
          sha256: first.seed.kept?.sha256,
        },
      ]);
    });

    it('asked the network for the checksum and the extract, and nothing else', () => {
      expect(firstRequests).toEqual([city.extract.checksumAddress, city.extract.address]);
    });

    it('is the same version, made again from the same extract, and asks the Source nothing', async () => {
      const again = await runOf(city).buildFromExtract({ cityId: city.cityId, firstDay, now });

      expect(again.build.manifest.versionId).toBe(first.build.manifest.versionId);
      expect(again.build.outcome).toBe('already-published');
      expect(again.loaded).toBe(false);
      expect(again.seed.snapshotId).toBe(first.seed.snapshotId);
      expect(network.take()).toEqual([]);
    }, 120_000);

    it('refuses to merge the seed of a changed city file into the city it holds', async () => {
      const changed = runOf({ ...city, embankmentWords: [] });

      await expect(
        changed.buildFromExtract({ cityId: city.cityId, firstDay, now }),
      ).rejects.toThrow(CityLoadedFromAnotherSeedError);
    }, 120_000);
  });
}

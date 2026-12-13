import type { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import { PlacesBase } from '../src/modules/places/internal/base/places-base.ts';
import { HoursService } from '../src/modules/places/internal/hours/hours.service.ts';
import { SeedLoader } from '../src/modules/places/internal/seed/seed-loader.ts';
import {
  describeSourceRuns,
  type SourceRunsContext,
} from '../src/modules/places/internal/sources/testing/source-runs.suite.ts';
import { Territories } from '../src/modules/places/internal/territories/territories.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { S3ObjectStore } from '../src/ports/object-store/s3-object-store.adapter.ts';
import { FaultyObjectStore } from '../src/ports/object-store/testing/faulty-object-store.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The runs of the Sources against a real Postgres and the object storage of
 * the compose environment (S1.3-03): the ledger of runs, the snapshot in
 * force when a Source or the store fails, the map connector asked through the
 * client of every Source, and the retention rule of old snapshots. The
 * network is a double: nothing is downloaded.
 */
const endpoint =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;

describe('the runs of the Sources against the compose services', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let context: SourceRunsContext;

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    pool = scratch.pool(3);
    const database = new Database(pool);
    const hours = new HoursService(database, new Territories(database));
    context = {
      database,
      unitOfWork: new UnitOfWork(pool),
      seed: new SeedLoader(new PlacesBase(database), hours),
      objects: new FaultyObjectStore(
        new S3ObjectStore({
          endpoint,
          linkEndpoint: endpoint,
          region: 'auto',
          accessKeyId: 'promenade-local',
          secretAccessKey: 'promenade-local-secret',
          publicBucket: 'promenade-public',
          privateBucket: 'promenade-private',
          publicBaseUrl: `${endpoint}/promenade-public`,
        }),
      ),
    };
  });

  afterAll(async () => {
    await pool.end();
    await scratch.drop();
  });

  describeSourceRuns(() => context);
});

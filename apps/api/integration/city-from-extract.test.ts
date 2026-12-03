import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import {
  type CityFromExtractContext,
  describeCityFromExtract,
} from '../src/modules/places/internal/sources/testing/city-from-extract.suite.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { S3ObjectStore } from '../src/ports/object-store/s3-object-store.adapter.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The first city from its extract (S1.1-10), on the small extract of an
 * invented town, against the Postgres and the object storage of the compose
 * environment: built twice from the same extract, the same version. DuckDB
 * reads the extract with its spatial extension, fetched once into
 * `DUCKDB_EXTENSION_DIR` (or DuckDB's own folder) when the machine lacks it.
 */
const endpoint =
  process.env['PROMENADE_TEST_OBJECT_STORE_ENDPOINT'] ??
  `http://127.0.0.1:${process.env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333'}`;

describe('the first city from its extract, against the compose services', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let context: CityFromExtractContext;

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    pool = new Pool({ connectionString: scratch.url, max: 3 });
    context = {
      database: new Database(pool),
      unitOfWork: new UnitOfWork(pool),
      objects: new S3ObjectStore({
        endpoint,
        linkEndpoint: endpoint,
        region: 'auto',
        accessKeyId: 'promenade-local',
        secretAccessKey: 'promenade-local-secret',
        publicBucket: 'promenade-public',
        privateBucket: 'promenade-private',
        publicBaseUrl: `${endpoint}/promenade-public`,
      }),
    };
  });

  afterAll(async () => {
    await pool.end();
    await scratch.drop();
  });

  describeCityFromExtract(() => context);
});

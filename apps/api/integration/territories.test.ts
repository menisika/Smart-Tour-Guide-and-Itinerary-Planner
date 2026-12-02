import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import {
  describeTerritories,
  type TerritoriesContext,
} from '../src/modules/places/internal/territories/testing/territories.suite.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The tree of Territories — parents from the boundaries, Territories with no
 * Entrance, the Access Rules combined down the tree — against a real Postgres
 * with PostGIS. The suite belongs to the module; this file gives it a database.
 */
describe('the tree of Territories against a real database', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let context: TerritoriesContext;

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    pool = new Pool({ connectionString: scratch.url, max: 3 });
    context = { database: new Database(pool), unitOfWork: new UnitOfWork(pool) };
  });

  afterAll(async () => {
    await pool.end();
    await scratch.drop();
  });

  describeTerritories(() => context);
});

import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import {
  describePlacesBase,
  type PlacesBaseContext,
} from '../src/modules/places/testing/places-base.suite.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The base of Places — regions, cities, areas, Places with their names, Access
 * Rules, themes and the references to change records — against a real
 * Postgres with every migration applied. The suite itself belongs to the
 * module; this file only gives it a database, which a module may not hold.
 */
describe('the places module against a real database', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let context: PlacesBaseContext;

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

  describePlacesBase(() => context);
});

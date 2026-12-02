import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import {
  describeHours,
  type HoursContext,
} from '../src/modules/places/internal/hours/testing/hours.suite.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

/**
 * The calendar of a city and the hours of its Places — the days of a holiday
 * calendar, and opening hours resolved into intervals in the city's zone and
 * calendar — against a real Postgres with every migration applied. The suite
 * belongs to the module; this file only gives it a database.
 */
describe('the hours of the places module against a real database', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let context: HoursContext;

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

  describeHours(() => context);
});

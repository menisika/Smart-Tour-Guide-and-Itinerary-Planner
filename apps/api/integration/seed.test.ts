import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import { PlacesBase } from '../src/modules/places/internal/base/places-base.ts';
import { HoursService } from '../src/modules/places/internal/hours/hours.service.ts';
import { SeedLoader } from '../src/modules/places/internal/seed/seed-loader.ts';
import {
  describeFixedTown,
  type FixedTownContext,
} from '../src/modules/places/internal/seed/testing/fixed-town.suite.ts';
import {
  describeSeedLoader,
  type SeedLoaderContext,
} from '../src/modules/places/internal/seed/testing/seed-loader.suite.ts';
import { Territories } from '../src/modules/places/internal/territories/territories.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

const townDir = join(import.meta.dirname, '../fixtures/small-fixed-city');

/**
 * The seed of the fixed town against a real Postgres: the loader by itself,
 * and then the three parts of the step together — the seed loaded into an
 * empty database, the parents computed, the hours resolved — which is the
 * "Done when" of S1.1-02.
 */
describe('the seed of the fixed town against a real database', () => {
  describe('the loader', () => {
    let scratch: ScratchDatabase;
    let pool: Pool;
    let folder: string;
    let context: SeedLoaderContext;

    beforeAll(async () => {
      scratch = await createScratchDatabase();
      await applyMigrations(scratch.url, { quiet: true });
      pool = new Pool({ connectionString: scratch.url, max: 3 });
      folder = await mkdtemp(join(tmpdir(), 'promenade-seed-'));
      const database = new Database(pool);
      let folders = 0;
      context = {
        database,
        unitOfWork: new UnitOfWork(pool),
        hours: new HoursService(database, new Territories(database)),
        townSeedDir: join(townDir, 'seed'),
        writeSeed: async (content) => {
          folders += 1;
          const dir = await mkdtemp(join(folder, `seed-${String(folders)}-`));
          for (const [name, value] of Object.entries(content)) {
            await writeFile(join(dir, name), JSON.stringify(value));
          }
          return dir;
        },
      };
    });

    afterAll(async () => {
      await pool.end();
      await scratch.drop();
      await rm(folder, { recursive: true, force: true });
    });

    describeSeedLoader(() => context);
  });

  describe('the three parts together', () => {
    let scratch: ScratchDatabase;
    let pool: Pool;
    let context: FixedTownContext;

    beforeAll(async () => {
      scratch = await createScratchDatabase();
      await applyMigrations(scratch.url, { quiet: true });
      pool = new Pool({ connectionString: scratch.url, max: 3 });
      const database = new Database(pool);
      const territories = new Territories(database);
      const hours = new HoursService(database, territories);
      context = {
        database,
        unitOfWork: new UnitOfWork(pool),
        seed: new SeedLoader(new PlacesBase(database), hours),
        territories,
        hours,
        townSeedDir: join(townDir, 'seed'),
        expectations: JSON.parse(
          readFileSync(join(townDir, 'expected.json'), 'utf8'),
        ) as FixedTownContext['expectations'],
      };
    });

    afterAll(async () => {
      await pool.end();
      await scratch.drop();
    });

    describeFixedTown(() => context);
  });
});

import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Pool } from 'pg';
import { afterAll, beforeAll, describe } from 'vitest';

import { applyMigrations } from '../src/migrate.ts';
import { PlacesBase } from '../src/modules/places/internal/base/places-base.ts';
import {
  mapCutterDouble,
  networkBuilderDouble,
} from '../src/modules/places/internal/city-version/testing/builders-double.ts';
import {
  type CityVersionContext,
  describeCityVersion,
} from '../src/modules/places/internal/city-version/testing/city-version.suite.ts';
import { HoursService } from '../src/modules/places/internal/hours/hours.service.ts';
import { SeedLoader } from '../src/modules/places/internal/seed/seed-loader.ts';
import { Territories } from '../src/modules/places/internal/territories/territories.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import { InMemoryObjectStore } from '../src/ports/object-store/testing/in-memory-object-store.ts';
import { createScratchDatabase, type ScratchDatabase } from './scratch-database.ts';

const townDir = join(import.meta.dirname, '../fixtures/small-fixed-city');

/**
 * The published city version against a real Postgres (S1.1-06): the fixed
 * town loaded from its seed, built, published and read back through
 * `PlacesApi`; built again and changed; and a second invented city added by
 * loading its data only.
 *
 * The network and the map are doubles here — what the build makes of the
 * Places, the hours and the register of versions is what is under test. The
 * graph, the matrix and the map archive of the fixed town are checked where
 * they are built.
 */
describe('the published city version against a real database', () => {
  let scratch: ScratchDatabase;
  let pool: Pool;
  let folder: string;
  let context: CityVersionContext;

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    await applyMigrations(scratch.url, { quiet: true });
    pool = new Pool({ connectionString: scratch.url, max: 3 });
    folder = await mkdtemp(join(tmpdir(), 'promenade-city-version-'));

    const database = new Database(pool);
    const territories = new Territories(database);
    const hours = new HoursService(database, territories);
    const files = new InMemoryObjectStore();
    let folders = 0;
    context = {
      database,
      unitOfWork: new UnitOfWork(pool),
      seed: new SeedLoader(new PlacesBase(database), hours),
      territories,
      hours,
      files,
      networks: networkBuilderDouble(files),
      maps: mapCutterDouble(files),
      townSeedDir: join(townDir, 'seed'),
      expectations: JSON.parse(readFileSync(join(townDir, 'expected.json'), 'utf8')) as unknown,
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

  describeCityVersion(() => context);
});

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { canonicalJson } from '../city-version/canonical-json.ts';
import { seedProblems } from '../seed/seed-checks.ts';
import { seedOfContent } from '../seed/seed-files.ts';
import type { SeedDocument } from '../seed-format.ts';
import { withExtractDatabase, type ExtractDatabaseSettings } from './extract-database.ts';
import { CityBoundaryNotInExtractError, seedFromExtract } from './extract-seed.ts';
import {
  expectedFixedTownSeed,
  fixedTownCityFile,
  fixedTownElements,
  testExtractDatabaseSettings,
  writeFixedTownExtract,
} from './testing/fixed-town-extract.ts';

/**
 * Every test here opens DuckDB, which loads its spatial extension, and reads
 * the small extract of the fixed town: about half a second of one core on a
 * quiet machine, and 2.9 s to 4.2 s measured on
 * 13 December 2026 at a load average of 33 to 44 on 14 cores, while the
 * default five seconds failed on a machine busier still. The time is CPU
 * time, a property of the test's set-up and not of the connector; the budget
 * is about seven times the slowest measured run, and a hang still fails.
 */
vi.setConfig({ testTimeout: 30_000 });

/**
 * The seed of a city read from the extract of its country, on a small
 * extract of an invented town (`fixtures/sources/fixed-town-extract`): the
 * fixed town's streets, and its Places and areas drawn as the map draws them.
 * `expected-seed.json` beside it is what the reader must make of them.
 */
describe('a seed read from an extract (ADR-0031, point 16)', () => {
  let settings: ExtractDatabaseSettings;
  let extractPath: string;
  let seed: SeedDocument;

  beforeAll(async () => {
    settings = await testExtractDatabaseSettings();
    extractPath = await writeFixedTownExtract();
    ({ seed } = await withExtractDatabase(settings, (database) =>
      seedFromExtract(database, extractPath, fixedTownCityFile()),
    ));
  }, 60_000);

  it('is the seed the invented town is expected to give', () => {
    expect(JSON.parse(JSON.stringify(seed))).toEqual(expectedFixedTownSeed());
  });

  it('holds together as the loader of a seed checks it', () => {
    const read = seedOfContent(seed, extractPath);
    expect(seedProblems(read)).toEqual([]);
    expect(read.places.length).toBe(seed['places.json'].length);
  });

  it('says what it read', async () => {
    const { report } = await withExtractDatabase(settings, (database) =>
      seedFromExtract(database, extractPath, fixedTownCityFile()),
    );
    expect(report).toEqual({
      placesByKind: {
        sight: 7,
        venue: 4,
        nature: 7,
        'memorial-plaque': 1,
        lodging: 1,
        entertainment: 1,
        'entertainment-by-session': 1,
        market: 1,
      },
      territories: 3,
      entrances: 3,
      areas: 2,
      unnamed: 1,
      // The office of the town council, known by its Wikidata item, and the
      // memorial drawn a second time four metres from the first.
      workingBuildings: 1,
      repeats: 1,
      localNamesLost: 1,
    });
  });

  it('is the same bytes, read again from the same extract', async () => {
    const again = await withExtractDatabase(settings, (database) =>
      seedFromExtract(database, extractPath, fixedTownCityFile()),
    );
    const asJson = (value: SeedDocument) =>
      canonicalJson(JSON.parse(JSON.stringify(value)) as Parameters<typeof canonicalJson>[0]);
    expect(asJson(again.seed)).toBe(asJson(seed));
  });

  it('is the same, whatever order the extract holds its objects in', async () => {
    const reversed = await writeFixedTownExtract([...fixedTownElements()].reverse());
    const again = await withExtractDatabase(settings, (database) =>
      seedFromExtract(database, reversed, fixedTownCityFile()),
    );
    expect(JSON.parse(JSON.stringify(again.seed))).toEqual(expectedFixedTownSeed());
  });

  it('refuses a city whose boundary the extract does not hold', async () => {
    const city = { ...fixedTownCityFile(), boundaryRelation: 999_999 };
    await expect(
      withExtractDatabase(settings, (database) => seedFromExtract(database, extractPath, city)),
    ).rejects.toThrow(CityBoundaryNotInExtractError);
  });

  it('refuses a boundary that does not close into an area', async () => {
    const elements = fixedTownElements().map((element) =>
      element.type === 'relation' && element.id === fixedTownCityFile().boundaryRelation
        ? { ...element, members: element.members.slice(0, 1) }
        : element,
    );
    const open = await writeFixedTownExtract(elements);
    await expect(
      withExtractDatabase(settings, (database) =>
        seedFromExtract(database, open, fixedTownCityFile()),
      ),
    ).rejects.toThrow(/does not close it into an area/);
  });
});

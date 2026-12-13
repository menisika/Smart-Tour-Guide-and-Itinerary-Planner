import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { type CityFile, cityFileOf } from '../city-file.ts';
import type { ExtractDatabaseSettings } from '../extract-database.ts';
import { type OsmJsonElement, osmPbfOf } from './osm-pbf-writer.ts';

/**
 * The fixed town as a city made from an extract (`apps/api/fixtures/sources/fixed-town-extract`):
 * its city file, its Places and areas drawn as objects of the map, and its
 * streets — those of `fixtures/small-fixed-city/streets`, which the graph of
 * the fixed town is built from. Written together into one `.osm.pbf` file,
 * they are the small extract of an invented town that the reader of extracts
 * is tested on.
 */
const fixturesDir = join(import.meta.dirname, '../../../../../../fixtures');
export const fixedTownExtractDir = join(fixturesDir, 'sources/fixed-town-extract');
export const fixedTownStreetsFile = join(fixturesDir, 'small-fixed-city/streets/streets.osm.json');
/**
 * The town's extract as a file, written from the elements below and kept
 * beside them: what the double of the map Source serves in the local
 * environment (`fixtures/sources/recordings.json`). A test draws it again
 * and compares it byte for byte; after a change of the elements, write it
 * again and commit it:
 *
 *     UPDATE_FIXED_TOWN_EXTRACT=1 pnpm vitest run fixed-town-extract
 */
export const fixedTownExtractFile = join(fixedTownExtractDir, 'fixed-town.osm.pbf');

function elementsOf(path: string): OsmJsonElement[] {
  const document = JSON.parse(readFileSync(path, 'utf8')) as { elements: OsmJsonElement[] };
  return document.elements;
}

/** The city file of the town. */
export function fixedTownCityFile(): CityFile {
  const path = join(fixedTownExtractDir, 'city.json');
  return cityFileOf(JSON.parse(readFileSync(path, 'utf8')), path);
}

/** Every element of the town's extract: its Places and areas, then its streets. */
export function fixedTownElements(): OsmJsonElement[] {
  return [
    ...elementsOf(join(fixedTownExtractDir, 'places.osm.json')),
    ...elementsOf(fixedTownStreetsFile),
  ];
}

/** The names of the variants of `variants.json`: one change of the map each. */
export type FixedTownVariant =
  'lifecycle-prefix' | 'closed-hours' | 'deleted-object' | 'other-hours';

interface VariantsDocument {
  readonly variants: Readonly<
    Record<
      string,
      {
        readonly replace: readonly OsmJsonElement[];
        readonly remove: readonly { readonly type: string; readonly id: number }[];
      }
    >
  >;
}

/** The elements of the town's extract with one variant of `variants.json` applied. */
export function fixedTownVariantElements(variant: FixedTownVariant): OsmJsonElement[] {
  const document = JSON.parse(
    readFileSync(join(fixedTownExtractDir, 'variants.json'), 'utf8'),
  ) as VariantsDocument;
  const change = document.variants[variant];
  if (change === undefined) throw new Error(`No variant "${variant}" of the town's extract.`);
  const same = (a: { type: string; id: number }, b: { type: string; id: number }) =>
    a.type === b.type && a.id === b.id;
  return fixedTownElements()
    .filter((element) => !change.remove.some((gone) => same(gone, element)))
    .map((element) => change.replace.find((one) => same(one, element)) ?? element);
}

/** The town's extract as the bytes of a `.osm.pbf` file. */
export function fixedTownExtract(
  elements: readonly OsmJsonElement[] = fixedTownElements(),
): Uint8Array {
  return osmPbfOf(elements);
}

/** Writes the extract into a new folder of the temporary directory and gives its path. */
export async function writeFixedTownExtract(
  elements: readonly OsmJsonElement[] = fixedTownElements(),
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'promenade-extract-'));
  const path = join(dir, 'town.osm.pbf');
  await writeFile(path, fixedTownExtract(elements));
  return path;
}

/** The seed the reader must make of the extract. */
export function expectedFixedTownSeed(): unknown {
  return JSON.parse(readFileSync(join(fixedTownExtractDir, 'expected-seed.json'), 'utf8'));
}

/**
 * Where tests find the spatial extension of DuckDB: the folder the
 * configuration names when it is set, otherwise DuckDB's own, so that the
 * extension is fetched once per machine and not once per test.
 */
export async function testExtractDatabaseSettings(): Promise<ExtractDatabaseSettings> {
  const scratchDir = await mkdtemp(join(tmpdir(), 'promenade-duckdb-'));
  const extensionDir =
    process.env['DUCKDB_EXTENSION_DIR'] ?? join(homedir(), '.duckdb', 'extensions');
  await mkdir(extensionDir, { recursive: true });
  return { extensionDir, scratchDir, threads: 2, memoryLimit: '1GB' };
}

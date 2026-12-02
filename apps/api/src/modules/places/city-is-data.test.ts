import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

/**
 * A city is data (`PLC-8`, `NFR-21`): no identifier, boundary or language of
 * a real city is fixed in code. This test searches the sources of the places
 * module — tests included — and the schema migrations for the names of the
 * cities and countries whose data the product holds.
 *
 * The names are data themselves, `apps/api/fixtures/names-kept-out-of-code.json`, so
 * that this file names none. Whoever loads the data of a city adds its names
 * there.
 */
const moduleDir = import.meta.dirname;
const apiDir = join(moduleDir, '../../..');
const migrationsDir = join(apiDir, 'migrations');

const { names } = z
  .object({ names: z.array(z.string().min(3)).min(1) })
  .parse(JSON.parse(readFileSync(join(apiDir, 'fixtures/names-kept-out-of-code.json'), 'utf8')));

interface Source {
  /** Path of the file, from `apps/api`. */
  readonly file: string;
  readonly text: string;
}

function sourcesUnder(dir: string, extension: string): Source[] {
  return (readdirSync(dir, { recursive: true }) as string[])
    .filter((name) => name.endsWith(extension))
    .sort()
    .map((name) => ({
      file: relative(apiDir, join(dir, name)),
      text: readFileSync(join(dir, name), 'utf8'),
    }));
}

/** Every place where a source — its path or one of its lines — holds one of the names. */
function mentions(sources: readonly Source[], kept: readonly string[]): string[] {
  const lowered = kept.map((name) => name.toLowerCase());
  const found: string[] = [];

  for (const source of sources) {
    [source.file, ...source.text.split('\n')].forEach((line, index) => {
      const text = line.toLowerCase();
      for (const name of lowered) {
        if (text.includes(name)) {
          found.push(`${source.file}${index === 0 ? '' : `:${index}`} names "${name}"`);
        }
      }
    });
  }

  return found;
}

describe('a city is data (PLC-8, NFR-21)', () => {
  const code = sourcesUnder(moduleDir, '.ts');
  const migrations = sourcesUnder(migrationsDir, '.sql');

  it('finds the sources of the module and the migrations', () => {
    expect(code.map((source) => source.file)).toContain('src/modules/places/index.ts');
    expect(migrations.length).toBeGreaterThan(0);
  });

  it('no source of the places module names a city or a country of the data', () => {
    expect(mentions(code, names)).toEqual([]);
  });

  it('no schema migration names a city or a country of the data', () => {
    expect(mentions(migrations, names)).toEqual([]);
  });

  it('the search finds a name in a line and in a path, in any letter case', () => {
    const sources = [
      { file: 'src/quiet.ts', text: 'export const margin = 1500;' },
      { file: 'src/loud.ts', text: "// first line\nconst zone = 'Somewhere/ZZYZX';" },
      { file: 'src/zzyzx/index.ts', text: '' },
    ];

    expect(mentions(sources, ['Zzyzx'])).toEqual([
      'src/loud.ts:2 names "zzyzx"',
      'src/zzyzx/index.ts names "zzyzx"',
    ]);
  });
});

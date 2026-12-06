import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The journal module keeps the rules of a module (ADR-0003, point 5): it
 * calls other modules only through their `index.ts`, reaches the database
 * only through `platform/database/index.ts`, and reads and writes only the
 * tables of its own schema, `journal`.
 *
 * The imports are read by dependency-cruiser with the rule set of
 * `.dependency-cruiser.cjs` — what `pnpm lint:boundaries` runs — over this
 * module alone. The statements are read here from every `sql` template of
 * the module; `tools/architecture-tests/src/schema-ownership.test.ts` reads
 * the same with PostgreSQL's own parser for every module.
 */

const MODULE = import.meta.dirname;
const ROOT = join(MODULE, '../../../../..');
const MODULES = 'apps/api/src/modules/';
const OWN = `${MODULES}journal/`;

interface Cruised {
  readonly summary: {
    readonly violations: readonly { readonly rule: { readonly name: string } }[];
  };
  readonly modules: readonly {
    readonly source: string;
    readonly dependencies: readonly { readonly resolved: string; readonly module: string }[];
  }[];
}

function cruiseModule(): { readonly exitCode: number | null; readonly report: Cruised } {
  const result = spawnSync(
    join(ROOT, 'node_modules/.bin/depcruise'),
    ['--config', '.dependency-cruiser.cjs', '--output-type', 'json', relative(ROOT, MODULE)],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  return { exitCode: result.status, report: JSON.parse(result.stdout) as Cruised };
}

/** The files of the module that run in the API: not its tests, not their doubles. */
function shippedSources(directory = MODULE): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'testing' ? [] : shippedSources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

/** Every relation a statement names after `from`, `join`, `into`, `update` or `table`, as written. */
function relationsOf(statement: string): string[] {
  const named = statement.matchAll(/\b(?:from|join|into|update|table)\s+([a-z_][a-z0-9_.]*)/gi);
  return [...named].map((match) => match[1] ?? '');
}

describe('the journal module keeps the rules of a module', () => {
  const { exitCode, report } = cruiseModule();
  const ownFiles = report.modules.filter((module) => module.source.startsWith(OWN));
  const dependencies = ownFiles.flatMap((module) =>
    module.dependencies.map((dependency) => ({ from: module.source, to: dependency.resolved })),
  );

  it('breaks no rule of `pnpm lint:boundaries`', () => {
    expect(report.summary.violations.map((violation) => violation.rule.name)).toEqual([]);
    expect(exitCode).toBe(0);
    expect(ownFiles.map((module) => module.source)).toContain(`${OWN}internal/journal-intake.ts`);
  });

  it('calls other modules through their index.ts only', () => {
    const otherModules = dependencies.filter(
      ({ to }) => to.startsWith(MODULES) && !to.startsWith(OWN),
    );

    expect(otherModules.map(({ to }) => to)).toContain(`${MODULES}identity/index.ts`);
    for (const { from, to } of otherModules) {
      expect(to, `${from} imports ${to}`).toMatch(/^apps\/api\/src\/modules\/[a-z-]+\/index\.ts$/);
    }
  });

  it('reaches the database through platform/database/index.ts only, never through pg', () => {
    for (const { from, to } of dependencies) {
      if (to.startsWith('apps/api/src/platform/database/')) {
        expect(to, `${from} imports ${to}`).toBe('apps/api/src/platform/database/index.ts');
      }
      expect(to, `${from} imports ${to}`).not.toMatch(/(^|\/)node_modules\/(pg|pg-pool)\//);
    }
  });

  it('reads and writes only the tables of its own schema, each named with it', () => {
    const statements = shippedSources().flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\bsql`([\s\S]*?)`/g)].map((match) => ({
        file: relative(ROOT, file),
        text: match[1] ?? '',
      })),
    );
    const relations = statements.flatMap(({ file, text }) =>
      relationsOf(text).map((relation) => ({ file, relation })),
    );

    expect(relations.length).toBeGreaterThan(0);
    for (const { file, relation } of relations) {
      expect(relation, `${file} names ${relation}`).toMatch(/^journal\.[a-z_][a-z0-9_]*$/);
    }
  });
});

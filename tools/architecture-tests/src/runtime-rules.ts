import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import ts from 'typescript';

/**
 * Two rules of the API's runtime that a tool checks (ADR-0024, rules 1 and 2;
 * ADR-0027, point 6).
 *
 * **No module starts a timer or an interval in the API process.** Nothing in
 * the API runs on a schedule of its own: the hourly tick is the one schedule,
 * and it is called from outside. So no source of the API names `setInterval`
 * or `setImmediate`, or imports `node:timers`; and `setTimeout` appears only
 * where it bounds work already started — a request's or a job's — never to
 * start work later. Tests and doubles (`testing/`) are not the API.
 *
 * **Every port has its fault-injecting double**, registered in
 * `apps/api/src/ports/fault-doubles.ts`.
 */

/** Where `setTimeout` may stand, by file under `apps/api/src`, and why. */
export const boundedTimers: Readonly<Record<string, string>> = {
  'platform/planner-pool/planner-pool.ts':
    'the deadline of one planning run, inside the request that asked for it',
  'modules/places/internal/sources/source-client.ts':
    "the waits and the time limits of a Source's requests, which only the batch jobs send",
  'modules/places/internal/sources/source-runs.ts':
    'the deadline of a run of a Source, inside the batch job that runs it',
  'platform/workflows/drain.ts':
    'the pause between two looks at the queues while the worker drains them, in the worker process only, which exits once they are empty',
  'ports/language-model/openai-compatible-language-model.adapter.ts':
    "the wait a model host asks for after a 429, at most 90 seconds, which only the batch jobs' Preparation waits",
  'ports/job-launcher/idempotent-job-launcher.ts':
    'the deadline of starting an execution, inside the request of the tick or of a launch',
};

const FORBIDDEN_EVERYWHERE = new Set(['setInterval', 'setImmediate']);
const TIMER_MODULES = new Set(['timers', 'node:timers', 'timers/promises', 'node:timers/promises']);

export interface TimerUse {
  /** The file, relative to the source folder, with `/` between its parts. */
  readonly file: string;
  readonly line: number;
  readonly what: string;
}

function sourcesUnder(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        if (entry === 'testing' || entry === 'node_modules') continue;
        walk(path);
      } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts') && !entry.endsWith('.d.ts')) {
        found.push(path);
      }
    }
  };
  walk(root);
  return found.sort();
}

/** Every use of a timer in the sources under `root` that the rule does not allow. */
export function forbiddenTimers(root: string): readonly TimerUse[] {
  const uses: TimerUse[] = [];
  for (const path of sourcesUnder(root)) {
    const file = relative(root, path).split(sep).join('/');
    const text = readFileSync(path, 'utf8');
    const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const lineOf = (node: ts.Node) =>
      tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
    const visit = (node: ts.Node): void => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        TIMER_MODULES.has(node.moduleSpecifier.text)
      ) {
        uses.push({ file, line: lineOf(node), what: `import of ${node.moduleSpecifier.text}` });
      }
      if (ts.isIdentifier(node) && !ts.isTypeQueryNode(node.parent)) {
        const name = node.text;
        if (FORBIDDEN_EVERYWHERE.has(name)) uses.push({ file, line: lineOf(node), what: name });
        if (name === 'setTimeout' && boundedTimers[file] === undefined) {
          uses.push({ file, line: lineOf(node), what: name });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return uses;
}

/** What `ports/fault-doubles.ts` says of each folder of `ports/`. */
export type PortFaultDouble =
  | { readonly double: string; readonly exported: string }
  | { readonly pending: string }
  | { readonly notAPort: string };

/** The ports of `portsDir` without a registered double, and the doubles registered that do not exist. */
export function portsWithoutDoubles(
  portsDir: string,
  registry: Readonly<Record<string, PortFaultDouble>>,
): readonly string[] {
  const problems: string[] = [];
  const folders = readdirSync(portsDir).filter((entry) =>
    statSync(join(portsDir, entry)).isDirectory(),
  );
  for (const folder of folders.sort()) {
    const entry = registry[folder];
    if (entry === undefined) {
      problems.push(
        `the port "${folder}" has no fault double registered in ports/fault-doubles.ts`,
      );
      continue;
    }
    if (!('double' in entry)) continue;
    const path = join(portsDir, entry.double);
    if (!existsSync(path)) {
      problems.push(`the double of "${folder}", ${entry.double}, does not exist`);
      continue;
    }
    if (!new RegExp(`export class ${entry.exported}\\b`).test(readFileSync(path, 'utf8'))) {
      problems.push(`${entry.double} exports no class ${entry.exported}`);
    }
  }
  for (const folder of Object.keys(registry)) {
    if (!folders.includes(folder))
      problems.push(`ports/fault-doubles.ts names "${folder}", which is no folder of ports/`);
  }
  return problems;
}

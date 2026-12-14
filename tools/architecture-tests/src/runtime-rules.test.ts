import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';
import {
  boundedTimers,
  forbiddenTimers,
  type PortFaultDouble,
  portsWithoutDoubles,
} from './runtime-rules.ts';

const apiSources = join(repositoryRoot, 'apps/api/src');

/** A tree of sources of its own, in the temporary folder, with the files given. */
function treeOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'promenade-runtime-rules-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

describe('no module starts a timer or an interval in the API process (ADR-0024, rules 1 and 2)', () => {
  it('holds for the sources of the API', () => {
    expect(forbiddenTimers(apiSources)).toEqual([]);
  });

  it('every file allowed a bounding timer is there', () => {
    const timers = forbiddenTimers(
      treeOf(
        Object.fromEntries(
          Object.keys(boundedTimers).map((file) => [file, 'setTimeout(() => undefined, 1);']),
        ),
      ),
    );
    expect(timers).toEqual([]);
  });

  it('fails on a deliberate setInterval in a module', () => {
    const root = treeOf({
      'modules/places/internal/refresh/poll.ts':
        'export function poll(): void {\n  setInterval(() => undefined, 60_000);\n}\n',
    });

    expect(forbiddenTimers(root)).toEqual([
      { file: 'modules/places/internal/refresh/poll.ts', line: 2, what: 'setInterval' },
    ]);
  });

  it('fails on a timer started anywhere else, and on the timers of node', () => {
    const root = treeOf({
      'modules/planning/internal/later.ts':
        'export const later = () => setTimeout(() => undefined, 5);\n',
      'platform/health/soon.ts':
        "import { setTimeout as wait } from 'node:timers/promises';\nexport const soon = wait;\n",
      'modules/journal/internal/next.ts':
        'export const next = () => setImmediate(() => undefined);\n',
      // A test, a double and a type are not the API.
      'modules/journal/internal/next.test.ts': 'setInterval(() => undefined, 1);\n',
      'modules/journal/testing/clock.ts': 'setInterval(() => undefined, 1);\n',
      'modules/journal/internal/timer.ts': 'export type Timer = ReturnType<typeof setTimeout>;\n',
    });

    expect(forbiddenTimers(root).map((use) => `${use.file} ${use.what}`)).toEqual([
      'modules/journal/internal/next.ts setImmediate',
      'modules/planning/internal/later.ts setTimeout',
      'platform/health/soon.ts import of node:timers/promises',
      'platform/health/soon.ts setTimeout',
    ]);
  });
});

describe('every port has a registered fault double (ADR-0027, point 6)', () => {
  it('holds for the ports of the API', async () => {
    const { portFaultDoubles } = (await import(join(apiSources, 'ports/fault-doubles.ts'))) as {
      portFaultDoubles: Readonly<Record<string, PortFaultDouble>>;
    };

    expect(portsWithoutDoubles(join(apiSources, 'ports'), portFaultDoubles)).toEqual([]);
  });

  it('fails on a port added without one, and on a double that is not there', () => {
    const root = treeOf({
      'object-store/testing/faulty-object-store.ts': 'export class FaultyObjectStore {}\n',
      'job-launcher/testing/faulty-job-executor.ts': 'export class SomethingElse {}\n',
      'notifier/notifier.port.ts': 'export interface Notifier {}\n',
    });

    expect(
      portsWithoutDoubles(root, {
        'object-store': {
          double: 'object-store/testing/faulty-object-store.ts',
          exported: 'FaultyObjectStore',
        },
        'job-launcher': {
          double: 'job-launcher/testing/faulty-job-executor.ts',
          exported: 'FaultyJobExecutor',
        },
        'speech-synthesis': { pending: 'S1.5-01' },
      }),
    ).toEqual([
      'job-launcher/testing/faulty-job-executor.ts exports no class FaultyJobExecutor',
      'the port "notifier" has no fault double registered in ports/fault-doubles.ts',
      'ports/fault-doubles.ts names "speech-synthesis", which is no folder of ports/',
    ]);
  });
});

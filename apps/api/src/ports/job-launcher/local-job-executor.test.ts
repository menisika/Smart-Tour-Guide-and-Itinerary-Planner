import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { JobLaunchError, LAUNCH_ID_VARIABLE } from './job-launcher.port.ts';
import { LocalJobExecutor } from './local-job-executor.adapter.ts';

/** Waits for a file the child writes when it is done: at most ten seconds. */
async function readWhenWritten(path: string): Promise<string> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    try {
      return await readFile(path, 'utf8');
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw new Error(`${path} was never written.`);
}

describe('the local executor (S1.3-07)', () => {
  it('starts the entry point with the command of the target and the launch, and does not wait for it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-executor-'));
    const out = join(dir, 'out.json');
    const entryPoint = join(dir, 'entry.mjs');
    // The child waits a little before it writes: the start resolves before it is done.
    await writeFile(
      entryPoint,
      `import { writeFileSync } from 'node:fs';
       setTimeout(() => writeFileSync(${JSON.stringify(out)}, JSON.stringify({
         args: process.argv.slice(2),
         launch: process.env[${JSON.stringify(LAUNCH_ID_VARIABLE)}],
       })), 200);`,
    );
    const executor = new LocalJobExecutor({ executable: process.execPath, entryPoint });

    await executor.execute({
      launchId: 'launch-1',
      target: { kind: 'job', name: 'environment-report', args: ['one', 'two'] },
    });
    const writtenAtStart = await readFile(out, 'utf8').catch(() => null);

    expect(writtenAtStart).toBeNull();
    expect(JSON.parse(await readWhenWritten(out))).toEqual({
      args: ['job', 'environment-report', 'one', 'two'],
      launch: 'launch-1',
    });
  });

  it('starts the worker as `worker`', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'promenade-executor-'));
    const out = join(dir, 'out.json');
    const entryPoint = join(dir, 'entry.mjs');
    await writeFile(
      entryPoint,
      `import { writeFileSync } from 'node:fs';
       writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.argv.slice(2)));`,
    );

    await new LocalJobExecutor({ executable: process.execPath, entryPoint }).execute({
      launchId: 'launch-2',
      target: { kind: 'worker' },
    });

    expect(JSON.parse(await readWhenWritten(out))).toEqual(['worker']);
  });

  it('rejects with a JobLaunchError when the process cannot be started', async () => {
    const executor = new LocalJobExecutor({
      executable: join(tmpdir(), 'no-such-executable-of-promenade'),
      entryPoint: 'entry.mjs',
    });

    const refused = await executor
      .execute({ launchId: 'launch-3', target: { kind: 'worker' } })
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(JobLaunchError);
  });
});

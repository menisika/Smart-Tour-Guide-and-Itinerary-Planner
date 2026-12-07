/**
 * The stand-in of the intake (`intake-process.ts`) as a server under the
 * suite: a process over a SQLite file, killed with SIGKILL and started again
 * on the same port and the same file.
 */
import { type ChildProcess, fork } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StoredRequest } from '../entry-kind.ts';
import type { ServerUnderTest } from '../server.ts';
import type { IntakeFault, IntakeSettings } from './intake-process.ts';

const PROCESS_FILE = fileURLToPath(new URL('./intake-process.ts', import.meta.url));

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => {
    probe.close(() => {
      resolve();
    });
  });
  if (address === null || typeof address === 'string') throw new Error('No port was given.');
  return address.port;
}

export interface FakeIntake extends ServerUnderTest {
  close(): Promise<void>;
}

export interface FakeIntakeOptions {
  readonly folder: string;
  readonly requests: readonly StoredRequest[];
  readonly fault?: IntakeFault | null;
}

export async function startFakeIntake(options: FakeIntakeOptions): Promise<FakeIntake> {
  const settings: IntakeSettings = {
    port: await freePort(),
    databasePath: join(options.folder, 'intake.db'),
    requests: options.requests,
    fault: options.fault ?? null,
  };
  let child: ChildProcess | null = null;

  const spawn = async () => {
    const started = fork(PROCESS_FILE, [JSON.stringify(settings)], {
      execArgv: ['--conditions=@promenade/source', '--disable-warning=ExperimentalWarning'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    await new Promise<void>((resolve, reject) => {
      started.once('exit', (code) => {
        reject(new Error(`The stand-in of the intake ended with ${code} before it was ready.`));
      });
      started.once('message', () => {
        resolve();
      });
    });
    started.removeAllListeners('exit');
    child = started;
  };

  const kill = async () => {
    const running = child;
    child = null;
    if (running === null) return;
    if (running.exitCode !== null || running.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      running.once('exit', () => {
        resolve();
      });
      running.kill('SIGKILL');
    });
  };

  await spawn();

  return {
    baseUrl: `http://127.0.0.1:${settings.port}`,
    // The stand-in dies the moment it is told to: the kill is ordered just after the request goes on.
    killOffsets: [0, 3],
    get killed() {
      return child === null;
    },
    kill,
    async restartIfKilled() {
      if (child === null) await spawn();
    },
    close: kill,
  };
}

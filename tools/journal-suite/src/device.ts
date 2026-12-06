/**
 * A phone, as the suite holds it: a process of its own (`device-process.ts`)
 * that runs the device's code over a database file, and that the suite can
 * kill with SIGKILL and start again over the same file.
 */
import { type ChildProcess, fork } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { JournalEntryDraft, JournalEnvelope, JournalSendReport } from '@promenade/contracts';

import {
  DEVICE_READY,
  type DeviceCommand,
  type DeviceModules,
  type DeviceReply,
  type DeviceSettings,
  type JournalContents,
} from './device-protocol.ts';

/** The root of the repository. */
export const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** The device's own code: the sender and the writer of the journal, and the device's migrations. */
export const deviceModules: DeviceModules = {
  send: join(repositoryRoot, 'apps/mobile/src/journal/send.ts'),
  append: join(repositoryRoot, 'apps/mobile/src/journal/append.ts'),
  migrate: join(repositoryRoot, 'apps/mobile/src/storage/migrate.ts'),
  database: join(repositoryRoot, 'apps/mobile/src/storage/testing/node-sqlite.ts'),
};

const PROCESS_FILE = fileURLToPath(new URL('./device-process.ts', import.meta.url));

/** The process of the phone died — killed by the suite — before it answered. */
export class DeviceGoneError extends Error {
  constructor() {
    super('The process of the phone is gone.');
    this.name = 'DeviceGoneError';
  }
}

type Reply<Op extends DeviceCommand['op']> = Extract<DeviceReply, { ok: true; op: Op }>;

interface Pending {
  readonly resolve: (reply: DeviceReply) => void;
  readonly reject: (error: Error) => void;
}

export interface Device {
  /** The identifier the journal of this phone gave itself. */
  readonly deviceId: string;
  /** Writes one action to the journal, in a transaction; the entries as they will travel. */
  append(draft: JournalEntryDraft): Promise<readonly JournalEnvelope[]>;
  /** One pass of the sender. Rejects with {@link DeviceGoneError} when the phone is killed meanwhile. */
  send(
    batchSize: number,
  ): Promise<{ readonly report: JournalSendReport; readonly anomalies: readonly string[] }>;
  inspect(): Promise<JournalContents>;
  /** Kills the process with SIGKILL and returns once it is gone. */
  kill(): Promise<void>;
  /** Whether the process was killed and not started again. */
  readonly gone: boolean;
  /** Starts a new process over the same file, as a phone does when the application is opened again. */
  restart(): Promise<void>;
  /** Opens another database: the same process serves the next script. */
  open(settings: DeviceSettings): Promise<void>;
  close(): Promise<void>;
}

export interface DeviceOptions {
  readonly modules?: DeviceModules;
}

export async function startDevice(
  settings: DeviceSettings,
  options: DeviceOptions = {},
): Promise<Device> {
  const modules = options.modules ?? deviceModules;
  let current = settings;
  let child: ChildProcess;
  let deviceId = '';
  let gone = false;
  let nextId = 1;
  const pending = new Map<number, Pending>();

  const spawn = async (): Promise<void> => {
    const started = fork(PROCESS_FILE, [repositoryRoot, JSON.stringify(modules)], {
      execArgv: ['--conditions=@promenade/source', '--disable-warning=ExperimentalWarning'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    await new Promise<void>((resolve, reject) => {
      const early = (code: number | null) => {
        reject(new Error(`The process of the phone ended with ${code} before it was ready.`));
      };
      started.once('exit', early);
      started.once('error', reject);
      started.once('message', (message) => {
        started.off('exit', early);
        if (message === DEVICE_READY) resolve();
        else reject(new Error(`The process of the phone said ${JSON.stringify(message)} first.`));
      });
    });
    started.on('message', (reply: DeviceReply) => {
      const waiting = pending.get(reply.id);
      if (waiting === undefined) return;
      pending.delete(reply.id);
      waiting.resolve(reply);
    });
    started.on('exit', () => {
      for (const waiting of pending.values()) waiting.reject(new DeviceGoneError());
      pending.clear();
    });
    child = started;
    gone = false;
  };

  const ask = <Op extends DeviceCommand['op']>(
    command: Omit<Extract<DeviceCommand, { op: Op }>, 'id'>,
  ): Promise<Reply<Op>> => {
    if (gone) return Promise.reject(new DeviceGoneError());
    const id = nextId;
    nextId += 1;
    return new Promise<DeviceReply>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.send({ ...command, id });
    }).then((reply) => {
      if (!reply.ok) throw new Error(`The phone failed: ${reply.error}`);
      return reply as Reply<Op>;
    });
  };

  const open = async (settingsToOpen: DeviceSettings) => {
    current = settingsToOpen;
    const reply = await ask<'open'>({ op: 'open', settings: settingsToOpen });
    deviceId = reply.deviceId;
  };

  const kill = async () => {
    if (gone) return;
    gone = true;
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      child.once('exit', () => {
        resolve();
      });
      child.kill('SIGKILL');
    });
  };

  await spawn();
  await open(current);

  return {
    get deviceId() {
      return deviceId;
    },
    get gone() {
      return gone;
    },
    append: async (draft) => (await ask<'append'>({ op: 'append', draft })).envelopes,
    send: async (batchSize) => {
      const reply = await ask<'send'>({ op: 'send', batchSize });
      return { report: reply.report, anomalies: reply.anomalies };
    },
    inspect: async () => (await ask<'inspect'>({ op: 'inspect' })).contents,
    kill,
    restart: async () => {
      await kill();
      await spawn();
      await open(current);
    },
    open,
    close: async () => {
      await kill();
    },
  };
}

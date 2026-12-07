/**
 * Plays a script against the server and says whether the server holds each
 * action exactly once.
 *
 * 1. The person's phones write the actions to their journals and run their
 *    senders as the script says, through the proxy, which injects the
 *    script's faults: the network drops, delays, cuts and repeats, and the
 *    phones and the API are killed.
 * 2. With the faults over, every sender runs until every journal is empty.
 * 3. Each journal must have numbered exactly the actions written to it, and
 *    each kind compares what the server holds with what the script says.
 * 4. Every entry is sent again, straight: the server must acknowledge all of
 *    them as applied, and hold exactly what it held before.
 */
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  CLIENT_VERSION_HEADER,
  journalAcknowledgementSchema,
  journalEndpoint,
  type JournalEnvelope,
  type JournalSendReport,
  MAX_JOURNAL_BATCH_ENTRIES,
} from '@promenade/contracts';

import { type Device, DeviceGoneError, startDevice } from './device.ts';
import type { DeviceFault, DeviceModules } from './device-protocol.ts';
import type { AnyEntryKind, Discrepancy, ServerReader } from './entry-kind.ts';
import type { People, Person } from './people.ts';
import { type Exchange, type FaultyProxy, startProxy } from './proxy.ts';
import type { FaultKind, Script } from './script.ts';
import type { ServerUnderTest } from './server.ts';

export interface RunnerOptions {
  readonly server: ServerUnderTest;
  readonly people: People;
  readonly kinds: readonly AnyEntryKind[];
  /** A folder of the run's own, for the phones' database files. */
  readonly folder: string;
  /** The value of the client's version header the phones send. */
  readonly client: string;
  /** How long a phone waits for an answer. */
  readonly timeoutMilliseconds: number;
  /** A deliberately wrong phone, for the suite's own tests. */
  readonly deviceFault?: DeviceFault | null;
  readonly deviceModules?: DeviceModules;
}

export interface ScriptStats {
  readonly actions: number;
  readonly devices: number;
  readonly batches: number;
  readonly faults: Readonly<Partial<Record<FaultKind, number>>>;
  readonly deviceKills: number;
  readonly serverKills: number;
}

export interface Verdict {
  readonly seed: number;
  readonly discrepancies: readonly Discrepancy[];
  readonly stats: ScriptStats;
  /** The exchanges of the script's faulty part, in order. */
  readonly exchanges: readonly Exchange[];
}

export interface Runner {
  run(script: Script): Promise<Verdict>;
  close(): Promise<void>;
}

/** The codes of a batch refused as a whole that say to send it again later. */
const COME_BACK_LATER = new Set(['request.too-many', 'server.busy']);

/** The passes of the drain, beyond one per step, before a journal that does not empty counts as lost. */
const DRAIN_SPARE_ROUNDS = 6;

export async function createRunner(options: RunnerOptions): Promise<Runner> {
  const phones: Device[] = [];
  let deviceKills = 0;
  let serverKills = 0;

  const proxy: FaultyProxy = await startProxy({
    upstream: options.server.baseUrl,
    stallMilliseconds: options.timeoutMilliseconds + 400,
    hooks: {
      killDevice: async (index) => {
        const phone = phones[index];
        if (phone === undefined || phone.gone) return;
        deviceKills += 1;
        await phone.kill();
      },
      killServer: async () => {
        serverKills += 1;
        await options.server.kill();
      },
    },
  });

  const straight = (person: Person) => ({
    'content-type': 'application/json',
    [CLIENT_VERSION_HEADER]: options.client,
    [AUTHORIZATION_HEADER]: `${AUTHORIZATION_SCHEME} ${person.token}`,
  });

  const readerOf = (person: Person): ServerReader => ({
    async get(path) {
      const answer = await fetch(`${options.server.baseUrl}${path}`, { headers: straight(person) });
      const text = await answer.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        // Kept as text, for the report.
      }
      return { status: answer.status, body };
    },
  });

  const run = async (script: Script): Promise<Verdict> => {
    const person = await options.people.create();
    const found: Discrepancy[] = [];
    const written: JournalEnvelope[][] = [];
    const acted: number[] = [];
    deviceKills = 0;
    serverKills = 0;

    // The phones of the script, each over a new file; a process is kept for the next script.
    for (let index = 0; index < script.devices; index += 1) {
      const settings = {
        databasePath: join(options.folder, `script-${script.seed}-phone-${index}.db`),
        journalUrl: proxy.url,
        token: person.token,
        client: options.client,
        device: index,
        timeoutMilliseconds: options.timeoutMilliseconds,
        fault: options.deviceFault ?? null,
      };
      const phone = phones[index];
      if (phone === undefined) {
        phones.push(
          await startDevice(
            settings,
            options.deviceModules ? { modules: options.deviceModules } : {},
          ),
        );
      } else if (phone.gone) {
        await phone.restart();
        await phone.open(settings);
      } else {
        await phone.open(settings);
      }
      written.push([]);
      acted.push(0);
    }

    const phoneAt = async (index: number): Promise<Device> => {
      const phone = phones[index];
      if (phone === undefined) throw new Error(`The script has no phone ${index}.`);
      if (phone.gone) await phone.restart();
      return phone;
    };

    /**
     * One pass of a phone's sender; `null` when the phone was killed during it.
     * A batch refused as a whole is a fault of the server unless it says to
     * come back later.
     */
    const pass = async (index: number, batchSize: number): Promise<JournalSendReport | null> => {
      const phone = await phoneAt(index);
      try {
        const { report, anomalies } = await phone.send(batchSize);
        for (const anomaly of anomalies) found.push({ kind: 'wrong', what: anomaly });
        const code = report.refusal?.code;
        if (code !== undefined && !COME_BACK_LATER.has(code)) {
          found.push({
            kind: 'wrong',
            what: `phone ${index}'s batch was refused as a whole: ${code}`,
          });
        }
        return report;
      } catch (error) {
        if (error instanceof DeviceGoneError) return null;
        throw error;
      } finally {
        // A kill ordered after the answer lands before the phone takes its next action.
        await proxy.idle();
        await options.server.restartIfKilled();
      }
    };

    // 1. The script, with its faults.
    proxy.plan(script.faults);
    for (const step of script.steps) {
      if (step.kind === 'act') {
        const phone = await phoneAt(step.device);
        written[step.device]?.push(...(await phone.append(step.draft)));
        acted[step.device] = (acted[step.device] ?? 0) + 1;
      } else {
        await pass(step.device, step.batchSize);
      }
    }
    await proxy.idle();
    await options.server.restartIfKilled();
    const exchanges = [...proxy.exchanges];
    for (const error of proxy.errors)
      found.push({ kind: 'wrong', what: `the proxy failed: ${error}` });

    // 2. The drain: no more faults, every sender until every journal is empty.
    proxy.plan(new Map());
    const rounds = script.steps.length + DRAIN_SPARE_ROUNDS;
    let empty = false;
    for (let round = 0; round < rounds && !empty; round += 1) {
      empty = true;
      for (let index = 0; index < script.devices; index += 1) {
        const report = await pass(index, MAX_JOURNAL_BATCH_ENTRIES);
        if (report?.outcome === 'empty') continue;
        empty = false;
        if (report?.outcome === 'refused') {
          await sleep(Math.min(report.refusal?.retryAfterSeconds ?? 1, 5) * 1000);
        }
      }
    }
    for (const error of proxy.errors)
      found.push({ kind: 'wrong', what: `the proxy failed: ${error}` });

    // 3. The journals, then the server.
    for (let index = 0; index < script.devices; index += 1) {
      const contents = await (await phoneAt(index)).inspect();
      if (contents.entries > 0) {
        found.push({
          kind: 'lost',
          what: `phone ${index} still holds ${contents.entries} entries the server never acknowledged${contents.refused.map((entry) => `; ${entry.stream} ${entry.sequence} refused with ${entry.code}`).join('')}`,
        });
      }
      const numbered = contents.streams.reduce((sum, stream) => sum + stream.lastSequence, 0);
      if (numbered > (acted[index] ?? 0)) {
        found.push({
          kind: 'duplicated',
          what: `phone ${index} numbered ${numbered} entries for ${acted[index] ?? 0} actions`,
        });
      }
    }
    const reader = readerOf(person);
    const verifyAll = async () => {
      const differences: Discrepancy[] = [];
      for (const kind of options.kinds) {
        differences.push(...(await kind.verify(script.expected.get(kind.name), reader)));
      }
      return differences;
    };
    const before = await verifyAll();
    found.push(...before);

    // 4. Everything again, straight to the server.
    for (let index = 0; index < script.devices; index += 1) {
      const entries = written[index] ?? [];
      const last = new Map<string, number>();
      for (const entry of entries)
        last.set(entry.stream, Math.max(last.get(entry.stream) ?? 0, entry.sequence));
      for (let start = 0; start < entries.length; start += MAX_JOURNAL_BATCH_ENTRIES) {
        const batch = { entries: entries.slice(start, start + MAX_JOURNAL_BATCH_ENTRIES) };
        const answer = await fetch(`${options.server.baseUrl}${journalEndpoint.path}`, {
          method: journalEndpoint.method,
          headers: straight(person),
          body: JSON.stringify(batch),
        });
        const text = await answer.text();
        const acknowledgement =
          answer.status === journalEndpoint.status
            ? journalAcknowledgementSchema.safeParse(JSON.parse(text))
            : null;
        if (acknowledgement?.success !== true) {
          found.push({
            kind: 'wrong',
            what: `sending phone ${index}'s entries again was answered ${answer.status}: ${text.slice(0, 300)}`,
          });
          continue;
        }
        for (const stream of acknowledgement.data.streams) {
          const expected = last.get(stream.stream) ?? 0;
          if (stream.appliedThrough < expected || stream.refused !== null) {
            found.push({
              kind: 'lost',
              what: `sent again, stream ${stream.stream} of phone ${index} stands at ${stream.appliedThrough}${stream.refused ? `, refused at ${stream.refused.sequence} with ${stream.refused.code}` : ''}, where ${expected} were applied`,
            });
          } else if (stream.appliedThrough > expected) {
            found.push({
              kind: 'duplicated',
              what: `stream ${stream.stream} of phone ${index} stands at ${stream.appliedThrough}, above the ${expected} entries the phone wrote`,
            });
          }
        }
      }
    }
    const said = new Set(before.map((difference) => difference.what));
    for (const difference of await verifyAll()) {
      if (!said.has(difference.what)) {
        found.push({
          kind: 'duplicated',
          what: `after everything was sent again: ${difference.what}`,
        });
      }
    }

    const faults: Partial<Record<FaultKind, number>> = {};
    for (const exchange of exchanges) {
      if (exchange.fault !== null) faults[exchange.fault] = (faults[exchange.fault] ?? 0) + 1;
    }
    return {
      seed: script.seed,
      discrepancies: found,
      exchanges,
      stats: {
        actions: acted.reduce((sum, count) => sum + count, 0),
        devices: script.devices,
        batches: exchanges.length,
        faults,
        deviceKills,
        serverKills,
      },
    };
  };

  return {
    run,
    async close() {
      await Promise.all(phones.map((phone) => phone.close()));
      await proxy.close();
    },
  };
}

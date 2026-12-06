/**
 * The process of one phone: it holds the journal's database in a file and
 * runs the device's own code over it — the sender and the writer of entries
 * of `apps/mobile/src/journal`, and the migrations of
 * `apps/mobile/src/storage` — with a transport that sends through the proxy.
 * The suite starts it, tells it what to do over IPC, and kills it with
 * SIGKILL at the points a script names; what it had committed to the file is
 * all that survives, as on a phone.
 *
 * The device's code is written for Metro: imports without extensions, and
 * TypeScript beyond what Node.js strips. It is loaded through Vite's module
 * runner, as Vitest loads it in the device's own tests.
 *
 * Started as `node --conditions=@promenade/source device-process.ts <root> <modules>`.
 */
import {
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  CLIENT_VERSION_HEADER,
  errorEnvelopeSchema,
  journalAcknowledgementSchema,
  journalEndpoint,
  type AppendJournalEntry,
  type JournalEnvelope,
  type JournalSqlDatabase,
  type JournalTransport,
  type SendJournal,
} from '@promenade/contracts';
import { createServer, createServerModuleRunner } from 'vite';

import {
  DEVICE_HEADER,
  DEVICE_READY,
  type DeviceCommand,
  type DeviceModules,
  type DeviceReply,
  type DeviceSettings,
} from './device-protocol.ts';

type DeviceDatabase = JournalSqlDatabase & { close(): void };

const [root, modulesArgument] = process.argv.slice(2);
if (root === undefined || modulesArgument === undefined) {
  throw new Error('Usage: device-process.ts <repository root> <modules as JSON>');
}
const modules = JSON.parse(modulesArgument) as DeviceModules;

const vite = await createServer({
  configFile: false,
  root,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  // The contract is loaded by Node.js itself, from its sources, as this file loads it:
  // one copy, and no transform of a large package at every start of a phone.
  ssr: {
    external: ['@promenade/contracts'],
    resolve: {
      conditions: ['@promenade/source', 'node'],
      externalConditions: ['@promenade/source', 'node'],
    },
  },
});
const runner = createServerModuleRunner(vite.environments.ssr, { hmr: false });

const { sendJournal } = await runner.import<{ sendJournal: SendJournal }>(modules.send);
const { appendJournalEntry } = await runner.import<{ appendJournalEntry: AppendJournalEntry }>(
  modules.append,
);
const { migrate } = await runner.import<{
  migrate: (database: JournalSqlDatabase) => Promise<number>;
}>(modules.migrate);
const { openNodeDatabase } = await runner.import<{
  openNodeDatabase: (path: string) => DeviceDatabase;
}>(modules.database);

let database: DeviceDatabase | null = null;
let settings: DeviceSettings | null = null;

function opened(): { database: DeviceDatabase; settings: DeviceSettings } {
  if (database === null || settings === null) throw new Error('The phone has no database open.');
  return { database, settings };
}

/** The transport of the suite: the token of the script's person, through the proxy. */
function transportOf(current: DeviceSettings, anomalies: string[]): JournalTransport {
  return async (batch) => {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${current.journalUrl}${journalEndpoint.path}`, {
        method: journalEndpoint.method,
        headers: {
          'content-type': 'application/json',
          [CLIENT_VERSION_HEADER]: current.client,
          [AUTHORIZATION_HEADER]: `${AUTHORIZATION_SCHEME} ${current.token}`,
          [DEVICE_HEADER]: String(current.device),
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(current.timeoutMilliseconds),
      });
      text = await response.text();
    } catch {
      return { kind: 'unreachable' };
    }

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      anomalies.push(
        `${journalEndpoint.path} answered ${response.status} with no JSON: ${text.slice(0, 200)}`,
      );
      return { kind: 'unreachable' };
    }
    if (response.status === journalEndpoint.status) {
      const acknowledgement = journalAcknowledgementSchema.safeParse(body);
      if (acknowledgement.success)
        return { kind: 'acknowledged', acknowledgement: acknowledgement.data };
      anomalies.push(`an acknowledgement out of its schema: ${text.slice(0, 300)}`);
      return { kind: 'unreachable' };
    }
    const envelope = errorEnvelopeSchema.safeParse(body);
    if (envelope.success) {
      return {
        kind: 'refused',
        code: envelope.data.error.code,
        retryAfterSeconds: envelope.data.error.retryAfterSeconds ?? null,
      };
    }
    anomalies.push(
      `${journalEndpoint.path} answered ${response.status} without the error envelope: ${text.slice(0, 200)}`,
    );
    return { kind: 'unreachable' };
  };
}

async function handle(command: DeviceCommand): Promise<DeviceReply> {
  switch (command.op) {
    case 'open': {
      database?.close();
      settings = command.settings;
      database = openNodeDatabase(command.settings.databasePath);
      await migrate(database);
      const row = await database.getFirstAsync<{ device_id: string }>(
        'SELECT device_id FROM journal_device WHERE id = 1',
        [],
      );
      if (row === null) throw new Error('The migrated database has no device identifier.');
      return { id: command.id, ok: true, op: 'open', deviceId: row.device_id };
    }
    case 'append': {
      const current = opened();
      const envelopes: JournalEnvelope[] = [];
      await current.database.withTransactionAsync(async () => {
        envelopes.push(await appendJournalEntry(current.database, command.draft));
        if (current.settings.fault === 'append-twice') {
          envelopes.push(await appendJournalEntry(current.database, command.draft));
        }
      });
      return { id: command.id, ok: true, op: 'append', envelopes };
    }
    case 'send': {
      const current = opened();
      const anomalies: string[] = [];
      const transport = transportOf(current.settings, anomalies);
      const faulty: JournalTransport =
        current.settings.fault === 'remove-on-unreachable'
          ? async (batch) => {
              const answer = await transport(batch);
              if (answer.kind === 'unreachable') {
                for (const entry of batch.entries) {
                  await current.database.runAsync(
                    'DELETE FROM journal_entry WHERE stream = ? AND sequence = ?',
                    [entry.stream, entry.sequence],
                  );
                }
              }
              return answer;
            }
          : transport;
      const report = await sendJournal({
        database: current.database,
        transport: faulty,
        batchSize: command.batchSize,
      });
      return { id: command.id, ok: true, op: 'send', report, anomalies };
    }
    case 'inspect': {
      const current = opened();
      const device = await current.database.getFirstAsync<{ device_id: string }>(
        'SELECT device_id FROM journal_device WHERE id = 1',
        [],
      );
      const entries = await current.database.getFirstAsync<{ total: number }>(
        'SELECT COUNT(*) AS total FROM journal_entry',
        [],
      );
      const streams = await current.database.getAllAsync<{ stream: string; last_sequence: number }>(
        'SELECT stream, last_sequence FROM journal_stream ORDER BY stream',
        [],
      );
      const refused = await current.database.getAllAsync<{
        stream: string;
        sequence: number;
        refused_code: string;
      }>(
        'SELECT stream, sequence, refused_code FROM journal_entry WHERE refused_code IS NOT NULL ORDER BY stream, sequence',
        [],
      );
      return {
        id: command.id,
        ok: true,
        op: 'inspect',
        contents: {
          deviceId: device?.device_id ?? '',
          entries: entries?.total ?? 0,
          streams: streams.map((row) => ({ stream: row.stream, lastSequence: row.last_sequence })),
          refused: refused.map((row) => ({
            stream: row.stream,
            sequence: row.sequence,
            code: row.refused_code,
          })),
        },
      };
    }
  }
}

process.on('message', (message: DeviceCommand) => {
  void handle(message)
    .catch((error: unknown): DeviceReply => ({
      id: message.id,
      ok: false,
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    }))
    .then((reply) => process.send?.(reply));
});
// A phone whose suite is gone has nobody to answer.
process.on('disconnect', () => process.exit(0));
process.send?.(DEVICE_READY);

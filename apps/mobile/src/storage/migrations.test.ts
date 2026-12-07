/// <reference types="node" />
import {
  journalEnvelopeSchema,
  type JournalSqlDatabase,
  routeVersionSchema,
} from '@promenade/contracts';
import { sampleRouteVersions } from '@promenade/contracts/testing';
import { describe, expect, it } from 'vitest';

import { migrate } from './migrate';
import type { SqlDatabase } from './sql-database';
import { openNodeDatabase } from './testing/node-sqlite';

/**
 * What `run` gives, as a promise even when it throws at once: the database of
 * the tests throws where expo-sqlite rejects.
 */
const attempt = async (run: () => Promise<unknown>): Promise<unknown> => run();

async function migrated() {
  const database = openNodeDatabase();
  await migrate(database);
  return database;
}

const deviceIdOf = async (database: SqlDatabase) =>
  (await database.getFirstAsync<{ device_id: string }>('SELECT device_id FROM journal_device', []))
    ?.device_id;

const insertEntry = (database: SqlDatabase, sequence: number, payload: string) =>
  database.runAsync(
    `INSERT INTO journal_entry (stream, sequence, device_id, entry_type, entry_version, outing_id, payload)
     VALUES ('routes', ?, 'device', 'route.deleted', 1, NULL, ?)`,
    [sequence, payload],
  );

describe('the journal on the device', () => {
  it('is handed the database of the device as the interface `contracts` declares for it', async () => {
    // A type check as much as a test: the device's `SqlDatabase`, which
    // expo-sqlite satisfies, is what the sender of the journal is handed.
    const device: SqlDatabase = await migrated();
    const journal: JournalSqlDatabase = device;
    expect(await journal.getFirstAsync('SELECT 1 AS one', [])).toEqual({ one: 1 });
  });

  it('has one identifier of the installation from the start, a UUID the envelope accepts', async () => {
    const database = await migrated();
    const other = await migrated();

    const deviceId = await deviceIdOf(database);
    expect(journalEnvelopeSchema.shape.deviceId.safeParse(deviceId).success).toBe(true);
    expect(await deviceIdOf(other)).not.toBe(deviceId);

    // The application is started again: the identifier stays what it was.
    await migrate(database);
    expect(await deviceIdOf(database)).toBe(deviceId);
    await expect(
      attempt(() =>
        database.runAsync('INSERT INTO journal_device (id, device_id) VALUES (2, ?)', [
          '00000000-0000-4000-8000-000000000000',
        ]),
      ),
    ).rejects.toThrow(/CHECK/);
    database.close();
    other.close();
  });

  it('makes a UUID the envelope accepts every time', async () => {
    for (let run = 0; run < 50; run += 1) {
      const database = await migrated();
      const deviceId = await deviceIdOf(database);
      expect(journalEnvelopeSchema.shape.deviceId.safeParse(deviceId).success, deviceId).toBe(true);
      database.close();
    }
  });

  it('holds an entry once per stream and number, with a JSON payload and the time it was written', async () => {
    const database = await migrated();

    await insertEntry(database, 1, '{"routeId":"r","deletedAt":1}');
    await expect(attempt(() => insertEntry(database, 1, '{}'))).rejects.toThrow(/UNIQUE/);
    await expect(attempt(() => insertEntry(database, 2, 'not json'))).rejects.toThrow(/json_valid/);
    await expect(attempt(() => insertEntry(database, 0, '{}'))).rejects.toThrow(/CHECK/);

    const row = await database.getFirstAsync<{ written_at: string; refused_code: string | null }>(
      'SELECT written_at, refused_code FROM journal_entry',
      [],
    );
    expect(Number.isNaN(Date.parse(row?.written_at ?? ''))).toBe(false);
    expect(row?.refused_code).toBeNull();
    database.close();
  });

  it('keeps the last number of a stream when its entries are gone', async () => {
    const database = await migrated();

    await database.runAsync(
      `INSERT INTO journal_stream (stream, last_sequence) VALUES ('routes', 1)
       ON CONFLICT (stream) DO UPDATE SET last_sequence = last_sequence + 1`,
      [],
    );
    await insertEntry(database, 1, '{}');
    await database.runAsync('DELETE FROM journal_entry', []);
    const stream = await database.getFirstAsync<{ last_sequence: number }>(
      'SELECT last_sequence FROM journal_stream',
      [],
    );
    expect(stream?.last_sequence).toBe(1);
    database.close();
  });
});

describe('saved Routes on the device', () => {
  it('opens a saved version as it was written, and keeps it when the Route leaves the collection', async () => {
    const database = await migrated();
    const [version] = sampleRouteVersions(1, 1);
    if (version === undefined) throw new Error('No version was generated.');

    await database.runAsync(
      `INSERT INTO route_version (version_id, route_id, parent_version_id, created_at, body)
       VALUES (?, ?, ?, ?, ?)`,
      [
        version.versionId,
        version.routeId,
        version.parentVersionId,
        version.createdAt,
        JSON.stringify(version),
      ],
    );
    await database.runAsync(
      `INSERT INTO saved_route (route_id, name, renamed_at, saved_at, current_version_id)
       VALUES (?, NULL, NULL, ?, ?)`,
      [version.routeId, version.createdAt, version.versionId],
    );
    const collection = () =>
      database.getAllAsync<{ route_id: string }>(
        'SELECT route_id FROM saved_route WHERE deleted_at IS NULL',
        [],
      );
    expect(await collection()).toEqual([{ route_id: version.routeId }]);

    await database.runAsync('UPDATE saved_route SET deleted_at = ? WHERE route_id = ?', [
      version.createdAt + 60,
      version.routeId,
    ]);
    expect(await collection()).toEqual([]);

    const kept = await database.getFirstAsync<{ body: string }>(
      'SELECT body FROM route_version WHERE route_id = ?',
      [version.routeId],
    );
    expect(routeVersionSchema.parse(JSON.parse(kept?.body ?? 'null'))).toEqual(version);
    database.close();
  });

  it('refuses a version whose body is not JSON', async () => {
    const database = await migrated();
    await expect(
      attempt(() =>
        database.runAsync(
          `INSERT INTO route_version (version_id, route_id, parent_version_id, created_at, body)
           VALUES ('v', 'r', NULL, 1, 'not json')`,
          [],
        ),
      ),
    ).rejects.toThrow(/json_valid/);
    database.close();
  });
});

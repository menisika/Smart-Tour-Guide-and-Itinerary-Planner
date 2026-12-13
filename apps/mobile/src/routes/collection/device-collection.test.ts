import { sampleRouteVersions } from '@promenade/contracts/testing';
import { ROUTES_JOURNAL_STREAM, routeEntrySchema } from '@promenade/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { migrate } from '../../storage/migrate';
import type { SqlDatabase } from '../../storage/sql-database';
import { openNodeDatabase } from '../../storage/testing/node-sqlite';
import { deviceCollection } from './device-collection';
import {
  collectionBehaves,
  COPIED_FROM,
  routesFrom,
  takesServerLines,
} from './testing/collection-behaviour';
import { appendToJournalTables } from './testing/journal-stand-in';

const open: { close(): void }[] = [];
afterEach(() => {
  for (const database of open.splice(0)) database.close();
});

async function freshDatabase() {
  const database = openNodeDatabase();
  open.push(database);
  await migrate(database);
  return database;
}

interface Entry {
  stream: string;
  sequence: number;
  entry_type: string;
  entry_version: number;
  payload: string;
}

const journalOf = (database: SqlDatabase) =>
  database.getAllAsync<Entry>(
    'SELECT stream, sequence, entry_type, entry_version, payload FROM journal_entry ORDER BY stream, sequence',
    [],
  );

const routes = routesFrom(sampleRouteVersions);
const { newRoute, childOf } = routes;

describe('saved Routes in the device database', () => {
  describe('as every place that keeps them', () => {
    collectionBehaves(routes, async () => {
      const database = await freshDatabase();
      const make = () => deviceCollection({ database, append: appendToJournalTables });
      return { collection: make(), reopen: () => Promise.resolve(make()) };
    });
  });

  describe('taking in the walking lines the server drew', () => {
    takesServerLines(routes, async (read) => {
      const database = await freshDatabase();
      return {
        collection: deviceCollection({ database, append: appendToJournalTables, read }),
        // The acknowledgement of the journal: the server holds every entry, and they leave it.
        deliver: async () => {
          await database.runAsync('DELETE FROM journal_entry', []);
        },
        actions: async () =>
          (
            await database.getFirstAsync<{ written: number }>(
              'SELECT COALESCE(SUM(last_sequence), 0) AS written FROM journal_stream',
              [],
            )
          )?.written ?? 0,
      };
    });
  });

  it('a saved Route is a row in the device database with one journal entry for it, and opens with no network', async () => {
    const database = await freshDatabase();
    const written = vi.fn();
    const collection = deviceCollection({ database, append: appendToJournalTables, written });
    const version = newRoute(21);

    await collection.save(version);

    expect(await database.getAllAsync('SELECT route_id FROM saved_route', [])).toEqual([
      { route_id: version.routeId },
    ]);
    expect(await database.getAllAsync('SELECT version_id FROM route_version', [])).toEqual([
      { version_id: version.versionId },
    ]);
    const entries = await journalOf(database);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      stream: ROUTES_JOURNAL_STREAM,
      sequence: 1,
      entry_type: 'route.version-created',
      entry_version: 1,
    });
    const entry = routeEntrySchema.parse({
      type: entries[0]?.entry_type,
      version: entries[0]?.entry_version,
      payload: JSON.parse(entries[0]?.payload ?? 'null') as unknown,
    });
    expect(entry.payload).toMatchObject({
      routeId: version.routeId,
      versionId: version.versionId,
      requestId: version.requestId,
      optionNumber: version.route.optionNumber,
    });
    expect(written).toHaveBeenCalledTimes(1);

    // Nothing here has a network to ask: the version opens whole from the rows.
    expect(await collection.open(version.routeId)).toEqual(version);
  });

  it('writes no coordinate to the journal: the entry names the stored request, not the Route', async () => {
    const database = await freshDatabase();
    const collection = deviceCollection({ database, append: appendToJournalTables });
    const version = newRoute(22);
    await collection.save(version);
    const [entry] = await journalOf(database);
    expect(Object.keys(JSON.parse(entry?.payload ?? '{}') as object).sort()).toEqual([
      'createdAt',
      'optionNumber',
      'parentVersionId',
      'requestId',
      'routeId',
      'versionId',
    ]);
  });

  it('writes one entry for each save, rename and delete, in the order they were made', async () => {
    const database = await freshDatabase();
    const written = vi.fn();
    const collection = deviceCollection({
      database,
      append: appendToJournalTables,
      written,
      now: () => 1_700_001_000,
    });
    const first = newRoute(23);
    await collection.save(first);
    await collection.save(first); // the same version again: nothing new to tell
    await collection.save(childOf(first, 24, first.createdAt + 10));
    await collection.rename(first.routeId, 'A name');
    await collection.rename(first.routeId, 'A name'); // unchanged: nothing to tell
    await collection.remove(first.routeId);
    await collection.remove(first.routeId); // gone: nothing to tell

    const entries = await journalOf(database);
    expect(entries.map((entry) => [entry.sequence, entry.entry_type])).toEqual([
      [1, 'route.version-created'],
      [2, 'route.version-created'],
      [3, 'route.renamed'],
      [4, 'route.deleted'],
    ]);
    expect(written).toHaveBeenCalledTimes(4);
  });

  it('tells the server of a copy by one entry that names the page and the version it was taken from', async () => {
    const database = await freshDatabase();
    const collection = deviceCollection({ database, append: appendToJournalTables });
    const copy = newRoute(25);
    await collection.copy(copy, COPIED_FROM);
    await collection.copy(copy, COPIED_FROM);

    const entries = await journalOf(database);
    expect(entries.map((entry) => entry.entry_type)).toEqual(['route.copied']);
    const [entry] = entries;
    if (entry === undefined) throw new Error('No entry.');
    expect(
      routeEntrySchema.parse({
        type: entry.entry_type,
        version: entry.entry_version,
        payload: JSON.parse(entry.payload) as unknown,
      }).payload,
    ).toEqual({
      routeId: copy.routeId,
      versionId: copy.versionId,
      requestId: copy.requestId,
      createdAt: copy.createdAt,
      ...COPIED_FROM,
    });
  });

  it('keeps nothing of an action whose journal entry cannot be written', async () => {
    const database = await freshDatabase();
    const collection = deviceCollection({
      database,
      append: () => Promise.reject(new Error('the journal is full')),
    });
    const version = newRoute(25);
    await expect(collection.save(version)).rejects.toThrow('the journal is full');
    expect(await database.getAllAsync('SELECT * FROM saved_route', [])).toEqual([]);
    expect(await database.getAllAsync('SELECT * FROM route_version', [])).toEqual([]);
  });

  it("deleting a Route removes it from the device's collection and keeps its versions", async () => {
    const database = await freshDatabase();
    const collection = deviceCollection({ database, append: appendToJournalTables });
    const version = newRoute(26);
    await collection.save(version);

    await collection.remove(version.routeId);

    expect((await collection.collection()).routes).toEqual([]);
    expect(await database.getAllAsync('SELECT version_id FROM route_version', [])).toEqual([
      { version_id: version.versionId },
    ]);
    const row = await database.getFirstAsync<{ deleted_at: number | null }>(
      'SELECT deleted_at FROM saved_route WHERE route_id = ?',
      [version.routeId],
    );
    expect(row?.deleted_at).not.toBeNull();
  });
});

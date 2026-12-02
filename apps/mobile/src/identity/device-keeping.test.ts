/// <reference types="node" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readDeviceSetting, writeDeviceSetting } from '../storage/device-settings';
import { migrate } from '../storage/migrate';
import type { SqlDatabase } from '../storage/sql-database';
import { openNodeDatabase } from '../storage/testing/node-sqlite';
import { createDeviceDatabaseBinding } from './device-database-binding';
import { createDeviceKeeping, GUEST_IDENTITY_SETTING } from './device-keeping';

const ready = (database: SqlDatabase) => ({ status: 'ready', database, schemaVersion: 1 }) as const;

/** The device's store with its database open, as it is once the application has started. */
function keepingOver(database: SqlDatabase) {
  const binding = createDeviceDatabaseBinding();
  binding.bind(ready(database));
  return createDeviceKeeping(binding);
}

describe('what Firebase keeps on the device', () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'promenade-identity-'));
    path = join(directory, 'promenade.db');
  });

  afterEach(() => {
    vi.useRealTimers();
    rmSync(directory, { recursive: true, force: true });
  });

  it('is there after the application was closed and opened again', async () => {
    const first = openNodeDatabase(path);
    await migrate(first);
    const before = keepingOver(first);
    expect(await before.mayHoldPerson()).toBe(false);
    await before.storage.setItem('the user', '{"uid":"one"}');
    first.close();

    const second = openNodeDatabase(path);
    await migrate(second);
    const after = keepingOver(second);
    expect(await after.mayHoldPerson()).toBe(true);
    expect(await after.storage.getItem('the user')).toBe('{"uid":"one"}');
    second.close();
  });

  it('lies in the device database as one setting and in no second store', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    const { storage } = keepingOver(database);

    await storage.setItem('the user', 'one');
    await storage.setItem('something else', 'two');

    const rows = await database.getAllAsync<{ key: string }>('SELECT key FROM device_setting', []);
    expect(rows).toEqual([{ key: GUEST_IDENTITY_SETTING }]);
    expect(await storage.getItem('the user')).toBe('one');
    expect(await storage.getItem('something else')).toBe('two');
    expect(await storage.getItem('never kept')).toBeNull();
    database.close();
  });

  it('leaves nothing behind once Firebase has removed what it kept', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    const keeping = keepingOver(database);

    await keeping.storage.setItem('the user', 'one');
    await keeping.storage.setItem('something else', 'two');
    await keeping.storage.removeItem('the user');
    expect(await keeping.mayHoldPerson()).toBe(true);
    expect(await keeping.storage.getItem('the user')).toBeNull();

    await keeping.storage.removeItem('something else');
    await keeping.storage.removeItem('never kept');
    expect(await keeping.mayHoldPerson()).toBe(false);
    expect(await readDeviceSetting(database, GUEST_IDENTITY_SETTING)).toBeNull();
    database.close();
  });

  it('keeps every write made at the same moment', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    const { storage } = keepingOver(database);

    await Promise.all([
      storage.setItem('a', '1'),
      storage.setItem('b', '2'),
      storage.removeItem('a'),
      storage.setItem('c', '3'),
    ]);

    expect(await storage.getItem('a')).toBeNull();
    expect(await storage.getItem('b')).toBe('2');
    expect(await storage.getItem('c')).toBe('3');
    database.close();
  });

  it('leaves the other settings of the device alone', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    await writeDeviceSetting(database, 'some.setting', 'kept');
    const { storage } = keepingOver(database);

    await storage.setItem('the user', 'one');
    await storage.removeItem('the user');

    expect(await readDeviceSetting(database, 'some.setting')).toBe('kept');
    database.close();
  });

  it('starts empty over a setting it cannot read', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    await writeDeviceSetting(database, GUEST_IDENTITY_SETTING, 'not what was written here');
    const { storage } = keepingOver(database);

    expect(await storage.getItem('the user')).toBeNull();
    await storage.setItem('the user', 'one');
    expect(await storage.getItem('the user')).toBe('one');
    database.close();
  });

  it('hands Firebase its own persistence over this store', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    const keeping = keepingOver(database);
    const getReactNativePersistence = vi.fn(() => 'the persistence');

    expect(keeping.persistence({ getReactNativePersistence } as never)).toBe('the persistence');
    expect(getReactNativePersistence).toHaveBeenCalledExactlyOnceWith(keeping.storage);
    expect(keeping.present()).toBe(true);
    database.close();
  });

  it('waits for the database while it is being opened', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    await keepingOver(database).storage.setItem('the user', 'one');

    const binding = createDeviceDatabaseBinding();
    const keeping = createDeviceKeeping(binding);
    binding.bind({ status: 'opening' });
    const asked = keeping.storage.getItem('the user');
    const held = keeping.mayHoldPerson();

    binding.bind(ready(database));

    expect(await asked).toBe('one');
    expect(await held).toBe(true);
    database.close();
  });

  it.each([
    { status: 'failed', error: new Error('the file did not open') } as const,
    { status: 'absent' } as const,
  ])('holds nobody and keeps nothing when the database is $status', async (state) => {
    const binding = createDeviceDatabaseBinding();
    binding.bind(state);
    const keeping = createDeviceKeeping(binding);

    expect(await keeping.mayHoldPerson()).toBe(false);
    expect(await keeping.storage.getItem('the user')).toBeNull();
    // Firebase reads a refused write as "this store is not available" and keeps the user in memory.
    await expect(keeping.storage.setItem('the user', 'one')).rejects.toThrow(/device database/);
    await expect(keeping.storage.removeItem('the user')).rejects.toThrow(/device database/);
  });

  it('gives up on a database that never opens, and stops waiting from then on', async () => {
    vi.useFakeTimers();
    const binding = createDeviceDatabaseBinding(1_000);
    const keeping = createDeviceKeeping(binding);

    const first = keeping.mayHoldPerson();
    await vi.advanceTimersByTimeAsync(999);
    const settled = vi.fn();
    void first.then(settled);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBe(false);

    // The next question is answered at once.
    expect(await keeping.mayHoldPerson()).toBe(false);

    // A database that opens late is used from then on.
    vi.useRealTimers();
    const database = openNodeDatabase(path);
    await migrate(database);
    binding.bind(ready(database));
    await keeping.storage.setItem('the user', 'one');
    expect(await keeping.mayHoldPerson()).toBe(true);
    database.close();
  });
});

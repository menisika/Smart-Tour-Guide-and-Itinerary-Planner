// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { DeviceDatabaseState } from '../storage/device-database';
import { DeviceDatabaseContext } from '../storage/DeviceDatabaseContext';
import { migrate } from '../storage/migrate';
import { openNodeDatabase } from '../storage/testing/node-sqlite';
import { deviceDatabaseBinding } from './device-database-binding';
import { GuestInDeviceDatabase } from './GuestInDeviceDatabase';

afterEach(cleanup);

const within = (state: DeviceDatabaseState) => (
  <DeviceDatabaseContext value={state}>
    <GuestInDeviceDatabase />
  </DeviceDatabaseContext>
);

describe('GuestInDeviceDatabase', () => {
  it('hands the identity the database of the device once it is open, and draws nothing', async () => {
    const database = openNodeDatabase();
    await migrate(database);

    const { container, rerender } = render(within({ status: 'opening' }));
    const asked = deviceDatabaseBinding.settled();
    rerender(within({ status: 'ready', database, schemaVersion: 1 }));

    expect(await asked).toBe(database);
    expect(await deviceDatabaseBinding.settled()).toBe(database);
    expect(container.innerHTML).toBe('');
    database.close();
  });

  it('tells the identity that the device has no database to keep a Guest in', async () => {
    render(within({ status: 'failed', error: new Error('the file did not open') }));

    expect(await deviceDatabaseBinding.settled()).toBeNull();
  });
});

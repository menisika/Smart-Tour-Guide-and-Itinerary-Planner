import { useEffect } from 'react';

import { useDeviceDatabase } from '../storage/DeviceDatabaseContext';
import { deviceDatabaseBinding } from './device-database-binding';

/**
 * Hands the device database to the identity, which keeps the Guest in it.
 * It stands once, inside `DeviceDatabaseProvider`, draws nothing and starts
 * nothing: the Guest is still made only by `ensureGuest`. In a browser the
 * database is absent and the Guest is kept by the browser itself.
 */
export function GuestInDeviceDatabase(): null {
  const deviceData = useDeviceDatabase();

  useEffect(() => {
    deviceDatabaseBinding.bind(deviceData);
  }, [deviceData]);

  return null;
}

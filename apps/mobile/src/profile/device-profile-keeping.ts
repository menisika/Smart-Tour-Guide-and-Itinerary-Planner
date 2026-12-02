import { useMemo } from 'react';

import { useDeviceDatabase } from '../storage/DeviceDatabaseContext';
import { readDeviceProfile, writeDeviceProfile } from './device-profile';
import type { ProfileKeepingState } from './profile-keeping-type';

/**
 * Keeps the Profile in the device database (ADR-0017, point 1): the screens
 * read it from the same file with and without a network. It stands inside
 * the provider of the device database.
 */
export function useDeviceProfileKeeping(): ProfileKeepingState {
  const deviceData = useDeviceDatabase();
  const database = deviceData.status === 'ready' ? deviceData.database : null;
  const opening = deviceData.status === 'opening';

  return useMemo<ProfileKeepingState>(() => {
    if (database !== null) {
      return {
        status: 'open',
        keeping: {
          read: () => readDeviceProfile(database),
          write: (kept) => writeDeviceProfile(database, kept),
        },
      };
    }
    return opening ? { status: 'opening' } : { status: 'none' };
  }, [database, opening]);
}

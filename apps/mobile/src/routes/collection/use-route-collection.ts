import { useMemo } from 'react';

import { useDeviceDatabase } from '../../storage/DeviceDatabaseContext';
import type { RouteCollection } from './collection-type';
import { deviceCollection } from './device-collection';
import { connectedJournal } from './journal-link';
import { serverVersion } from './server-version';

/**
 * The saved Routes of this device: in the device database on a phone, with
 * their entries in its journal (the browser has a file of its own beside this
 * one). `null` while the database is not open, and when it did not open or the
 * journal is not connected: nothing can be kept, and nobody is offered to.
 */
export function useRouteCollection(): RouteCollection | null {
  const state = useDeviceDatabase();
  const database = state.status === 'ready' ? state.database : null;
  return useMemo(() => {
    const journal = connectedJournal();
    if (database === null || journal === null) return null;
    return deviceCollection({
      database,
      append: journal.append,
      written: journal.written,
      read: serverVersion,
    });
  }, [database]);
}

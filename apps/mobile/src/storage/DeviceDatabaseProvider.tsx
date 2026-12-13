import { openDatabaseAsync } from 'expo-sqlite';
import { useEffect, useState, type ReactNode } from 'react';

import { appendJournalEntry, startDeviceJournal } from '../journal';
import { connectJournal } from '../routes/collection';
import { deviceCollection } from '../routes/collection/device-collection';
import { serverVersion } from '../routes/collection/server-version';
import { DEVICE_DATABASE_NAME, type DeviceDatabaseState } from './device-database';
import { DeviceDatabaseContext } from './DeviceDatabaseContext';
import { migrate } from './migrate';

/**
 * Opens the database of the device once, brings it to the latest structure
 * and hands it to the screens. The browser has a file of its own beside this
 * one (`DeviceDatabaseProvider.web.tsx`).
 *
 * With the database it starts the sender of the journal (ADR-0017, point 2)
 * and connects the journal to the saved Routes before any screen sees the
 * database, so that a Route saved on the first screen already has its entry.
 * The sender is nudged at once: what an earlier run left unsent goes first.
 * Whenever the server acknowledges entries, the saved Routes take in the
 * walking lines it drew for the versions they made (ADR-0009, point 5).
 */
export function DeviceDatabaseProvider({ children }: { readonly children: ReactNode }) {
  const [state, setState] = useState<DeviceDatabaseState>({ status: 'opening' });

  useEffect(() => {
    // Set when the provider is gone before the file has opened.
    const provider: { mounted: boolean; stopJournal: (() => void) | null } = {
      mounted: true,
      stopJournal: null,
    };

    void (async () => {
      try {
        const database = await openDatabaseAsync(DEVICE_DATABASE_NAME);
        // The journal of an Outing is written while it is read (ADR-0017).
        await database.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
        const schemaVersion = await migrate(database);
        if (provider.mounted) {
          // Only the lines are taken through this collection: it writes no entry.
          const lines = deviceCollection({
            database,
            append: appendJournalEntry,
            read: serverVersion,
          });
          const journal = startDeviceJournal(database, {
            acknowledged: () => lines.takeLines(),
          });
          provider.stopJournal = () => {
            journal.stop();
          };
          connectJournal({
            append: appendJournalEntry,
            written: () => {
              journal.nudge();
            },
          });
          journal.nudge();
          setState({ status: 'ready', database, schemaVersion });
        }
      } catch (error) {
        if (provider.mounted) {
          setState({ status: 'failed', error });
        }
      }
    })();

    return () => {
      provider.mounted = false;
      if (provider.stopJournal !== null) {
        provider.stopJournal();
        connectJournal(null);
      }
    };
  }, []);

  return <DeviceDatabaseContext value={state}>{children}</DeviceDatabaseContext>;
}

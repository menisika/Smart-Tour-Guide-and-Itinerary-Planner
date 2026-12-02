import type { DeviceDatabaseState } from '../storage/device-database';
import type { SqlDatabase } from '../storage/sql-database';

/**
 * How long a question waits for the device database to open. Opening and
 * migrating takes milliseconds; the limit only keeps a request from waiting
 * for ever on a database that was never handed over.
 */
export const DEVICE_DATABASE_WAIT_MS = 10_000;

/**
 * The device database, handed from the tree of screens — where it is opened
 * (`DeviceDatabaseProvider`) — to the identity, whose functions are called
 * outside any screen: before a request, before an entry of the journal.
 */
export interface DeviceDatabaseBinding {
  /** Tells the identity what the provider knows now. */
  bind(state: DeviceDatabaseState): void;
  /**
   * The database once it is open. `null` when the device has none to give:
   * it failed to open, this is a browser, or it did not open in time.
   */
  settled(): Promise<SqlDatabase | null>;
}

export function createDeviceDatabaseBinding(
  waitMs: number = DEVICE_DATABASE_WAIT_MS,
): DeviceDatabaseBinding {
  let state: DeviceDatabaseState = { status: 'opening' };
  let gaveUp = false;
  const waiting = new Set<(database: SqlDatabase | null) => void>();

  const databaseOf = (known: DeviceDatabaseState): SqlDatabase | null =>
    known.status === 'ready' ? known.database : null;

  return {
    bind(next) {
      state = next;
      if (next.status === 'opening') return;
      for (const answer of [...waiting]) answer(databaseOf(next));
    },

    settled() {
      if (state.status !== 'opening' || gaveUp) return Promise.resolve(databaseOf(state));

      return new Promise((resolve) => {
        const answer = (database: SqlDatabase | null) => {
          clearTimeout(limit);
          waiting.delete(answer);
          resolve(database);
        };
        const limit = setTimeout(() => {
          // Whoever asks next is answered at once; a database that opens
          // later is still used from that moment on.
          gaveUp = true;
          answer(null);
        }, waitMs);
        waiting.add(answer);
      });
    },
  };
}

/** The binding of the running application, filled by `GuestInDeviceDatabase`. */
export const deviceDatabaseBinding = createDeviceDatabaseBinding();

import type { Persistence, ReactNativeAsyncStorage } from 'firebase/auth';

import {
  readDeviceSetting,
  removeDeviceSetting,
  writeDeviceSetting,
} from '../storage/device-settings';
import type { SqlDatabase } from '../storage/sql-database';
import type { DeviceDatabaseBinding } from './device-database-binding';
import type { GuestKeeping } from './guest-keeping-type';

/**
 * The setting of the device that holds everything Firebase keeps about its
 * user: the identifier, and the token that renews its sign-in. One setting,
 * whatever names Firebase uses inside it, so that the device can tell whether
 * it holds a person by looking at one row — without loading Firebase.
 */
export const GUEST_IDENTITY_SETTING = 'identity.firebase';

/** What Firebase asked to keep, by the names it chose. */
type Kept = Map<string, string>;

function parseKept(text: string | null): Kept {
  if (text === null) return new Map();
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return new Map(
        Object.entries(parsed).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );
    }
  } catch {
    // Not what was written here: there is nothing to restore from it.
  }
  return new Map();
}

/**
 * What the SDK's build for React Native adds to the others: a persistence
 * over a store the application hands it. The type checker reads the typings
 * shared by every build, which do not list it; Metro gives a phone the build
 * that has it.
 */
interface ForReactNative {
  readonly getReactNativePersistence: (storage: ReactNativeAsyncStorage) => Persistence;
}

export interface DeviceKeeping extends GuestKeeping {
  /** The store handed to Firebase, in the shape its SDK for React Native asks for. */
  readonly storage: ReactNativeAsyncStorage;
}

/**
 * Keeps the Guest in the device database (`ACC-2`): Firebase is given a
 * persistence over the settings of the device instead of a store of its own,
 * so the identity survives a restart and lies where the rest of the Guest's
 * data lies.
 *
 * When the device database did not open, a write is refused; Firebase then
 * holds its user in memory, and the Guest lasts until the application is
 * closed — as every other choice made on such a device does.
 */
export function createDeviceKeeping(binding: DeviceDatabaseBinding): DeviceKeeping {
  // Firebase asks without waiting for its last answer; a change reads the
  // setting and writes it back, so the changes take turns.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <Result>(task: () => Promise<Result>): Promise<Result> => {
    const done = last.then(task);
    last = done.catch(() => undefined);
    return done;
  };

  const change = (alter: (kept: Kept) => void): Promise<void> =>
    inTurn(async () => {
      const database = await binding.settled();
      if (database === null) {
        throw new Error('The device database is not open: the Guest cannot be kept on the device.');
      }
      const kept = await readKept(database);
      alter(kept);
      if (kept.size === 0) await removeDeviceSetting(database, GUEST_IDENTITY_SETTING);
      else {
        await writeDeviceSetting(
          database,
          GUEST_IDENTITY_SETTING,
          JSON.stringify(Object.fromEntries(kept)),
        );
      }
    });

  const readKept = async (database: SqlDatabase): Promise<Kept> =>
    parseKept(await readDeviceSetting(database, GUEST_IDENTITY_SETTING));

  const storage: ReactNativeAsyncStorage = {
    getItem: (key) =>
      inTurn(async () => {
        const database = await binding.settled();
        return database === null ? null : ((await readKept(database)).get(key) ?? null);
      }),
    setItem: (key, value) => change((kept) => kept.set(key, value)),
    removeItem: (key) => change((kept) => kept.delete(key)),
  };

  return {
    storage,
    present: () => true,
    mayHoldPerson: () =>
      inTurn(async () => {
        const database = await binding.settled();
        if (database === null) return false;
        return (await readDeviceSetting(database, GUEST_IDENTITY_SETTING)) !== null;
      }),
    persistence: (auth) =>
      (auth as typeof auth & ForReactNative).getReactNativePersistence(storage),
    note: () => Promise.resolve(),
  };
}

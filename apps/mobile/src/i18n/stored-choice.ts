import { useCallback, useEffect, useState } from 'react';

import {
  readDeviceSetting,
  removeDeviceSetting,
  writeDeviceSetting,
} from '../storage/device-settings';
import { useDeviceDatabase } from '../storage/DeviceDatabaseContext';
import type { SqlDatabase } from '../storage/sql-database';
import type { StoredChoice } from './stored-choice-type';

/** The key of the choice among the settings of the device. Its value is the code of a language. */
export const INTERFACE_LANGUAGE_SETTING = 'interface.language';

/**
 * The choice as the phone keeps it: a setting of the device, read once the
 * database is open. While the database is opening the choice is `pending`;
 * when it did not open, the person has chosen nothing that can be known, and
 * a choice made now holds until the application is closed.
 */
export function useStoredChoice(): StoredChoice {
  const deviceData = useDeviceDatabase();
  const database = deviceData.status === 'ready' ? deviceData.database : null;

  const [read, setRead] = useState<{
    readonly from: SqlDatabase;
    readonly chosen: string | null;
  } | null>(null);
  const [made, setMade] = useState<{ readonly chosen: string | null } | null>(null);

  useEffect(() => {
    if (database === null) return;
    let current = true;
    readDeviceSetting(database, INTERFACE_LANGUAGE_SETTING).then(
      (chosen) => {
        if (current) setRead({ from: database, chosen });
      },
      () => {
        if (current) setRead({ from: database, chosen: null });
      },
    );
    return () => {
      current = false;
    };
  }, [database]);

  useEffect(() => {
    if (database === null || made === null) return;
    const written =
      made.chosen === null
        ? removeDeviceSetting(database, INTERFACE_LANGUAGE_SETTING)
        : writeDeviceSetting(database, INTERFACE_LANGUAGE_SETTING, made.chosen);
    // A choice that could not be written still holds until the application is closed.
    written.catch(() => undefined);
  }, [database, made]);

  const store = useCallback((code: string | null) => {
    setMade({ chosen: code });
  }, []);

  const known =
    made !== null ||
    deviceData.status === 'failed' ||
    deviceData.status === 'absent' ||
    (database !== null && read?.from === database);

  return {
    status: known ? 'known' : 'pending',
    chosen: made !== null ? made.chosen : (read?.chosen ?? null),
    store,
  };
}

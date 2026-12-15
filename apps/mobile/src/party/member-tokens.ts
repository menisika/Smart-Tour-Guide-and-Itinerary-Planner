import { useMemo } from 'react';

import {
  readDeviceSetting,
  removeDeviceSetting,
  writeDeviceSetting,
} from '../storage/device-settings';
import { useDeviceDatabase } from '../storage/DeviceDatabaseContext';
import type { MemberTokens } from './member-tokens-type';

const keyOf = (outingId: string) => `party.member.${outingId}`;

/**
 * Where a phone keeps the member token of each Party it answered (`PTY-3`):
 * the device database, a setting per Outing. While the database is not open,
 * nothing is kept and nothing is found.
 */
export function useMemberTokens(): MemberTokens | null {
  const state = useDeviceDatabase();
  const database = state.status === 'ready' ? state.database : null;
  return useMemo(
    () =>
      database === null
        ? null
        : {
            get: (outingId) => readDeviceSetting(database, keyOf(outingId)),
            put: (outingId, memberToken) =>
              writeDeviceSetting(database, keyOf(outingId), memberToken),
            forget: (outingId) => removeDeviceSetting(database, keyOf(outingId)),
          },
    [database],
  );
}

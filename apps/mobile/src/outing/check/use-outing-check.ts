import { useEffect, useSyncExternalStore } from 'react';

import { type CheckView, outingCheck } from './check-store';

/** The device check as a screen sees it; the check opens its log the first time it is looked at. */
export function useOutingCheck(): CheckView {
  const view = useSyncExternalStore(outingCheck.subscribe, outingCheck.view, outingCheck.view);
  useEffect(() => {
    void outingCheck.open();
  }, []);
  return view;
}

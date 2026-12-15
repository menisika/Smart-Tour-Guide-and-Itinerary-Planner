import { consoleChangesEndpoint } from '@promenade/contracts';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import { useLoaded } from '../api/use-loaded.ts';
import { useSession } from '../session/session.tsx';
import { useCity } from './city.tsx';

/** How many Proposed Changes of the city wait for a Curator: the count beside "Changes" in the navigation. */
export interface QueueCount {
  /** `null` while it is not known: not read yet, or the person's roles do not open the queue. */
  readonly waiting: number | null;
  /** The queue was read or answered on its page: the count it gave. */
  readonly report: (waiting: number) => void;
}

const QueueCountContext = createContext<QueueCount>({ waiting: null, report: () => undefined });

export function useQueueCount(): QueueCount {
  return useContext(QueueCountContext);
}

/**
 * Reads the count once per city when the console opens; the page of changes
 * reports it again after each answer, so the navigation never lags behind
 * what the Curator just did. A refusal or a failure leaves it unknown: the
 * navigation then shows no count, never a wrong one.
 */
export function QueueCountProvider({ children }: { readonly children: ReactNode }) {
  const session = useSession();
  const { city } = useCity();
  const cityId = city?.cityId ?? '';
  const [reported, setReported] = useState<{
    readonly cityId: string;
    readonly waiting: number;
  } | null>(null);
  const { loaded } = useLoaded(`queue-count ${cityId}`, (signal) =>
    cityId === ''
      ? Promise.resolve(null)
      : session
          .ask(consoleChangesEndpoint, { params: { cityId } }, signal)
          .then((answer) => answer.figures.waiting)
          .catch(() => null),
  );
  const report = useCallback(
    (waiting: number) => {
      setReported({ cityId, waiting });
    },
    [cityId],
  );
  const waiting =
    reported !== null && reported.cityId === cityId
      ? reported.waiting
      : loaded.kind === 'ready'
        ? loaded.value
        : null;
  const value = useMemo(() => ({ waiting, report }), [waiting, report]);
  return <QueueCountContext value={value}>{children}</QueueCountContext>;
}

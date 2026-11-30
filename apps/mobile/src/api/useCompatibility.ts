import { compatibilityEndpoint, isUpdateRequired } from '@promenade/contracts';
import { useEffect, useState } from 'react';

import { apiOrigin, callApi } from './client';

/**
 * `update-required` when the API no longer serves this version of the client;
 * `unknown` until it has answered, or when it cannot be reached — the
 * application works offline, and a missing answer is not a reason to stop it.
 */
export type Compatibility = 'unknown' | 'served' | 'update-required';

/** Asks the API once, when the application starts, whether it still serves this version. */
export function useCompatibility(
  origin: string | null = apiOrigin(),
  call: typeof callApi = callApi,
): Compatibility {
  const [compatibility, setCompatibility] = useState<Compatibility>('unknown');

  useEffect(() => {
    if (origin === null) return;
    const controller = new AbortController();

    void call(origin, compatibilityEndpoint.path, { signal: controller.signal })
      .then(async (response) => {
        const answer: unknown = await response.json();
        if (controller.signal.aborted) return;
        if (isUpdateRequired(answer)) setCompatibility('update-required');
        else if (response.ok) setCompatibility('served');
      })
      .catch(() => {
        // Offline, or the API is asleep: say nothing.
      });

    return () => {
      controller.abort();
    };
  }, [origin, call]);

  return compatibility;
}

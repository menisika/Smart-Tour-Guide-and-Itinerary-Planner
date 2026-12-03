import { router, useLocalSearchParams } from 'expo-router';

import { RunsScreen, type ShownRuns } from '../routes/check/RunsScreen';
import { shellPageMetadata } from '../web/page-metadata';

export const generateMetadata = shellPageMetadata('runs.title');

/**
 * The request the address names. The address counts from 1, as the page
 * numbers the requests; the page counts from 0, as a run stores them.
 */
function positionOf(value: string | undefined): number | undefined {
  if (value === undefined || !/^[1-9]\d{0,3}$/.test(value)) return undefined;
  return Number(value) - 1;
}

/**
 * The page of the stored runs of Route requests (S1.1-10), on the pattern of
 * `/map-check`: no section leads here; it is opened by its address in the
 * local environment, where the job `route-run` prints it. The address names
 * the run, the run beside it and the request looked at —
 * `/routes-check?run=…&compare=…&request=3` —, so that a look can be sent.
 */
export default function RoutesCheckRoute() {
  const params = useLocalSearchParams<{ run?: string; compare?: string; request?: string }>();
  const shown: ShownRuns = {
    run: params.run,
    compare: params.compare,
    request: positionOf(params.request),
  };

  return (
    <RunsScreen
      shown={shown}
      onShow={(next) => {
        // Each part the next look leaves out is taken out of the address.
        router.setParams({
          run: next.run,
          compare: next.compare,
          request: next.request === undefined ? undefined : String(next.request + 1),
        });
      }}
    />
  );
}

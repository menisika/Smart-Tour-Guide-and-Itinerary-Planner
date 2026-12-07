import { router, useLocalSearchParams } from 'expo-router';

import { RouteScreen } from '../../routes/saved/RouteScreen';
import { shellPageMetadata } from '../../web/page-metadata';
import { PageTitle } from '../../web/PageTitle';

export const generateMetadata = shellPageMetadata('routes.title');

/**
 * A saved Route on its own screen (`EDT-1…6`, `EDT-8`), at `/route/<routeId>`:
 * read from this device, so it opens with no network (`ACC-2`).
 */
export default function SavedRouteRoute() {
  const { routeId } = useLocalSearchParams<{ routeId: string }>();
  return (
    <>
      <PageTitle titleKey="routes.title" />
      <RouteScreen
        routeId={routeId}
        onBack={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/routes');
        }}
      />
    </>
  );
}

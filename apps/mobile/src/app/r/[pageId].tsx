import { router, useLocalSearchParams } from 'expo-router';

import { RoutePageScreen } from '../../route-page/RoutePageScreen';

/**
 * A Route Page opened in the application on a phone (`EDT-7`), at
 * `/r/<pageId>`: read from the API, since a phone renders no page on a
 * server. The web has its own file, which the server renders with the
 * Route and its link preview (`[pageId].web.tsx`).
 */
export default function RoutePageRoute() {
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  return (
    <RoutePageScreen
      pageId={pageId}
      initial={null}
      onOpenRoute={(routeId) => {
        router.replace(`/route/${routeId}`);
      }}
      onStart={() => {
        router.replace('/');
      }}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/routes');
      }}
    />
  );
}

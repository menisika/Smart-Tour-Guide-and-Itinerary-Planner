import { router, useLocalSearchParams } from 'expo-router';

import { PlaceScreen } from '../../place/PlaceScreen';

/**
 * The screen of a Place and its Story (S1.11-01; `KNW-15…17`), at
 * `/place/<placeId>`, in the application and on the public web: opened from
 * a stop of an offered Route, of a saved one, or of a Route Page, read from
 * the API without a token.
 */
export default function PlaceRoute() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  return (
    <PlaceScreen
      placeId={placeId}
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}
      onStart={() => {
        router.push('/');
      }}
    />
  );
}

import { useLocalSearchParams } from 'expo-router';

import { OutingCheckScreen } from '../outing/check/OutingCheckScreen';
import { shellPageMetadata } from '../web/page-metadata';

export const generateMetadata = shellPageMetadata('check.title');

/**
 * The page of the device check (S1.3-10, S1.3-11), on the pattern of
 * `/map-check`: no section leads here; the check build opens it by its address
 * — `promenade://outing-check` — which may carry the address of the map's
 * archive (`?map=…`), so that it need not be typed on the phone.
 */
export default function OutingCheckRoute() {
  const params = useLocalSearchParams<{ map?: string }>();
  return <OutingCheckScreen mapArchive={params.map} />;
}

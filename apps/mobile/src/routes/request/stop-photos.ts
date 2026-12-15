import type { PlacePhoto } from '@promenade/contracts';

import type { Credit } from '../../ui/lists/CreditRow';
import { creditsOnce } from '../../ui/route/PhotoCredits';
import type { ShownStop } from './offered';

/** What a stop shows of a photograph and says of its provenance. */
export type StopPhoto = Pick<PlacePhoto, 'url' | 'author' | 'licence' | 'sourcePage'>;

/**
 * The photograph of a stop (`KNW-17`; S1.11-01): the one the caller names —
 * a Route Page's, as the base holds it when the page is read — else the one
 * its Place carries. A Break shows the sign of a Break, never a photograph.
 */
export function photoOfStop(
  shown: ShownStop,
  photos?: ReadonlyMap<string, PlacePhoto>,
): StopPhoto | undefined {
  if (shown.type === 'break' || shown.place === null) return undefined;
  return photos?.get(shown.place.placeId) ?? shown.place.photo;
}

/** Whom the photographs of these stops are to be credited to, each once, in the order of the stops. */
export function creditsOfStops(
  stops: readonly ShownStop[],
  photos?: ReadonlyMap<string, PlacePhoto>,
): Credit[] {
  return creditsOnce(
    stops.flatMap((shown) => {
      const photo = photoOfStop(shown, photos);
      if (photo === undefined || shown.place === null) return [];
      return [
        {
          photo: { uri: photo.url },
          kind: shown.place.kindId,
          name: shown.name,
          lang: shown.lang,
          author: photo.author,
          licence: photo.licence,
          page: photo.sourcePage,
        },
      ];
    }),
  );
}

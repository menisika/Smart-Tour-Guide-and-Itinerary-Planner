import type { Photo } from '@promenade/contracts';

import type { PlacePhotosApi } from '../../../places/index.ts';

/** The photographs of the places module, as a test gives them: none, or those it names by Place. */
export function photosDouble(
  photos: ReadonlyMap<string, Photo> = new Map(),
): Pick<PlacePhotosApi, 'photosOf'> & { readonly asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    photosOf(placeIds) {
      asked.push([...placeIds]);
      return Promise.resolve(
        new Map([...photos].filter(([placeId]) => placeIds.includes(placeId))),
      );
    },
  };
}

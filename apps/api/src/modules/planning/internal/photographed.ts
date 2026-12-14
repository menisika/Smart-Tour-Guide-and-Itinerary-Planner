/**
 * The photographs of the Places a Route names (S1.11-01; `KNW-17`,
 * `NFR-19`): every `RoutePlace` the module answers with — the Places of an
 * offered Route and its spare ones, those of an edit, of a saved version —
 * carries the photograph the base holds for it, read once per answer
 * through `PlacePhotosApi` of the places module. A Place with none carries
 * none, and the client shows the sign of its kind.
 */
import type {
  Photo,
  RouteEditGround,
  RouteEdited,
  RoutePlace,
  RouteRequestAnswer,
} from '@promenade/contracts';

import type { PlacePhotosApi } from '../../places/index.ts';

export type Photos = ReadonlyMap<string, Photo>;

/** A Place with its photograph, or as it is when the base has none. */
export function photographed(place: RoutePlace, photos: Photos): RoutePlace {
  const photo = photos.get(place.placeId);
  if (photo === undefined) return place;
  return { ...place, photo };
}

export function photographedAll(places: readonly RoutePlace[], photos: Photos): RoutePlace[] {
  return places.map((place) => photographed(place, photos));
}

/** What the edits of a Route are computed with, its spare Places photographed. */
export function groundPhotographed(ground: RouteEditGround, photos: Photos): RouteEditGround {
  return { ...ground, spares: photographedAll(ground.spares, photos) };
}

/** The Places an answer names besides its `places`: the spare ones of each Route. */
export function sparePlaceIds(answer: RouteRequestAnswer): string[] {
  if (answer.outcome !== 'options') return [];
  return answer.routes.flatMap((offered) =>
    (offered.travel?.spares ?? []).map((place) => place.placeId),
  );
}

/** An answer whose Routes' spare Places are photographed. */
export function answerPhotographed(answer: RouteRequestAnswer, photos: Photos): RouteRequestAnswer {
  if (answer.outcome !== 'options') return answer;
  return {
    ...answer,
    routes: answer.routes.map((offered) =>
      offered.travel === undefined
        ? offered
        : { ...offered, travel: groundPhotographed(offered.travel, photos) },
    ),
  };
}

/** An edit whose Places and spare Places are photographed. */
export function editedPhotographed(edited: RouteEdited, photos: Photos): RouteEdited {
  return {
    ...edited,
    places: photographedAll(edited.places, photos),
    travel: groundPhotographed(edited.travel, photos),
  };
}

/** The Places of an edit, and its spare ones. */
export function placeIdsOfEdited(edited: RouteEdited): string[] {
  return [
    ...edited.places.map((place) => place.placeId),
    ...edited.travel.spares.map((place) => place.placeId),
  ];
}

/** Reads the photographs of these Places, once. */
export function photosOf(
  source: Pick<PlacePhotosApi, 'photosOf'>,
  placeIds: readonly string[],
): Promise<Photos> {
  return source.photosOf([...new Set(placeIds)]);
}

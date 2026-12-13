import {
  copiedVersionOf,
  routePageIdSchema,
  type PlacePhoto,
  type RoutePageRead,
  type RoutePageReader,
  ROUTE_PAGE_READER_KEY,
  type RouteVersion,
  type SharedRoute,
} from '@promenade/contracts';
import type { Translator } from '@promenade/i18n';

import { nameOf, samePoint } from '../routes/request/offered';
import { routeTitle } from '../routes/saved/say-version';

/**
 * A shared Route as its Route Page shows it (`EDT-7`): through the same
 * screens' parts a saved version is shown with, from a version made of what
 * the page holds and nothing else (`copiedVersionOf`) — where the page left
 * an end out, that version begins at its first stop or ends at its last, and
 * the page shows neither that end nor its leg (`RTE-19`).
 */
export function versionOfShared(shared: SharedRoute): RouteVersion | null {
  return copiedVersionOf(shared, {
    routeId: shared.pageId,
    versionId: shared.versionId,
    requestId: shared.pageId,
    createdAt: shared.editedAt,
  });
}

/** The ends a page shows: those the person picked on the map. */
export function endsShown(shared: SharedRoute): {
  readonly start: boolean;
  readonly finish: boolean;
} {
  return { start: shared.start !== null, finish: shared.finish !== null };
}

/**
 * Whether a shared Route comes back where it started, so that its finish is
 * a return: the start and the finish its page carries are one point. A page
 * that leaves an end out cannot tell, and its Route ends at its last stop —
 * the time it gives for the finish is the departure from there.
 */
export function returnsOnPage(shared: SharedRoute): boolean {
  return shared.start !== null && shared.finish !== null && samePoint(shared.start, shared.finish);
}

/** The photographs of a shared Route, by the Place they show: the first of each. */
export function photosOf(shared: SharedRoute): ReadonlyMap<string, PlacePhoto> {
  const photos = new Map<string, PlacePhoto>();
  for (const photo of shared.photos)
    if (!photos.has(photo.placeId)) photos.set(photo.placeId, photo);
  return photos;
}

/** The name of a shared Route: the one its person gave it, else one made of its character and Places. */
export function sharedTitle(t: Translator['t'], shared: SharedRoute): string {
  return routeTitle(t, shared.name, {
    character: shared.character,
    placeCount: shared.stops.filter((stop) => stop.type === 'place').length,
  });
}

/** The names of its stops in order, in the reader's language, else by their local names (`I18N-2`). */
export function stopNames(shared: SharedRoute, locale: string): readonly string[] {
  return shared.stops.flatMap((stop) => {
    const placeId =
      stop.type === 'place'
        ? stop.placeId
        : shared.breaks.find((item) => item.breakId === stop.breakId)?.placeId;
    const place = shared.places.find((one) => one.placeId === placeId);
    return place === undefined ? [] : [nameOf(place, locale).name];
  });
}

/**
 * The Route Page of `pageId`, read on the server that renders it, inside the
 * API's process (ADR-0007, point 2): through the reader the API puts on
 * `globalThis`. `null` where there is none — the development server of the
 * web — and the page asks the endpoint from the browser.
 */
export async function readOnServer(pageId: string): Promise<RoutePageRead | null> {
  if (!routePageIdSchema.safeParse(pageId).success) {
    return { ok: false, code: 'planning.route-page-unknown' };
  }
  const reader = (globalThis as { [ROUTE_PAGE_READER_KEY]?: RoutePageReader })[
    ROUTE_PAGE_READER_KEY
  ];
  if (reader === undefined) return null;
  try {
    return await reader.read(pageId);
  } catch {
    return null;
  }
}

import {
  currentRouteVersion,
  editResultOf,
  type EntryEdit,
  routeNameSchema,
  ROUTES_JOURNAL_STREAM,
  type RouteEntry,
  type RouteRequest,
  type RouteVersion,
  type RouteVersionSummary,
  type SavedRoute,
} from '@promenade/contracts';

import type { Offer } from '../request/offered';

/**
 * Saved Routes as the device and the browser keep them (`EDT-6`, `EDT-8`,
 * `ACC-2`): a version made from an option the server offered, the summary the
 * collection shows of it, and the entry that tells the server about it. Pure
 * functions; keeping and sending are `device-collection.ts` and
 * `browser-collection.ts`.
 */

/** The stream every entry about saved Routes travels in, on a phone. */
export const STREAM = ROUTES_JOURNAL_STREAM;

/** Where a version made by this device gets its identifiers and its time. */
export interface Making {
  readonly newId: () => string;
  /** Whole seconds since the Unix epoch. */
  readonly now: () => number;
}

/**
 * The first version of a new Route, made from option `optionNumber` of
 * `offer` — the options the screen shows, each with the answer that carried
 * it. `request` is what was sent to ask for them. Nothing is asked of the
 * server: the version holds everything the answer held of the option, so that
 * the saved Route opens with no network. `null` when the offer holds no such
 * option.
 */
export function firstVersionOfOption(
  offer: Offer,
  optionNumber: number,
  request: RouteRequest,
  making: Making,
): RouteVersion | null {
  const offered = offer.routes.find((one) => one.route.optionNumber === optionNumber);
  const answer = offer.answers.get(optionNumber);
  if (offered === undefined || answer === undefined) return null;
  const { route, legLines } = offered;

  const breakIds = new Set<string>();
  const placeIds = new Set<string>();
  for (const stop of route.stops) {
    if (stop.type === 'place') placeIds.add(stop.placeId);
    else {
      breakIds.add(stop.breakId);
      const at = offer.breakPlaces.get(stop.breakId);
      if (at !== undefined) placeIds.add(at);
    }
  }
  const byIdentifier = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

  return {
    routeId: making.newId(),
    versionId: making.newId(),
    parentVersionId: null,
    createdAt: making.now(),
    requestId: answer.requestId,
    request: { ...request, optionNumber },
    versions: answer.versions,
    checkedAt: answer.checkedAt,
    route,
    legLines,
    violations: [],
    places: [...placeIds].sort(byIdentifier).flatMap((placeId) => {
      const place = offer.places.get(placeId);
      return place === undefined ? [] : [place];
    }),
    breaks: [...breakIds].sort(byIdentifier).flatMap((breakId) => {
      const placeId = offer.breakPlaces.get(breakId);
      return placeId === undefined ? [] : [{ breakId, placeId }];
    }),
    // What its edits are computed with, so that most of them need no network (`EDT-1…4`).
    ...(offered.travel === undefined ? {} : { travel: offered.travel }),
  };
}

/** The entry that tells the server a version was made (version 1 of the entry). */
export function versionCreatedEntry(version: RouteVersion): RouteEntry {
  return {
    type: 'route.version-created',
    version: 1,
    payload: {
      routeId: version.routeId,
      versionId: version.versionId,
      parentVersionId: version.parentVersionId,
      createdAt: version.createdAt,
      requestId: version.requestId,
      optionNumber: version.route.optionNumber,
    },
  };
}

/**
 * The entry that tells the server a version was made by an edit: the edit
 * the device computed, which the server replays, or the edit the server
 * computed, adopted by identifier — and the Route the device found it to
 * give. It holds no coordinate (ADR-0009, point 5, as amended).
 */
export function versionEditedEntry(version: RouteVersion, edit: EntryEdit): RouteEntry {
  if (version.parentVersionId === null) throw new Error('An edited version has a parent.');
  return {
    type: 'route.version-edited',
    version: 1,
    payload: {
      routeId: version.routeId,
      versionId: version.versionId,
      parentVersionId: version.parentVersionId,
      createdAt: version.createdAt,
      edit,
      result: editResultOf(version.route),
    },
  };
}

/** Where a copy of a shared Route was taken from: its Route Page, and the version the page showed (`CAT-1`). */
export interface CopySource {
  readonly pageId: string;
  readonly sourceVersionId: string;
}

/**
 * The entry that tells the server a copy was taken (`route.copied`): the
 * server makes the copy's version itself from the version the page showed,
 * as `copiedVersionOf` made it here, and keeps the copy's request under
 * `requestId`. It holds no coordinate.
 */
export function copiedEntry(version: RouteVersion, from: CopySource): RouteEntry {
  return {
    type: 'route.copied',
    version: 1,
    payload: {
      routeId: version.routeId,
      versionId: version.versionId,
      requestId: version.requestId,
      createdAt: version.createdAt,
      pageId: from.pageId,
      sourceVersionId: from.sourceVersionId,
    },
  };
}

export function renamedEntry(routeId: string, name: string | null, renamedAt: number): RouteEntry {
  return { type: 'route.renamed', version: 1, payload: { routeId, name, renamedAt } };
}

export function deletedEntry(routeId: string, deletedAt: number): RouteEntry {
  return { type: 'route.deleted', version: 1, payload: { routeId, deletedAt } };
}

/** What the collection shows of a version without opening it. */
export function summaryOf(version: RouteVersion): RouteVersionSummary {
  const { route } = version;
  return {
    versionId: version.versionId,
    parentVersionId: version.parentVersionId,
    createdAt: version.createdAt,
    cityId: version.request.cityId,
    travelMode: version.request.travelMode,
    character: route.character,
    startAt: route.startAt,
    finishAt: route.finishAt,
    placeCount: route.stops.filter((stop) => stop.type === 'place').length,
    origin: route.origin,
    violationCount: version.violations.length,
  };
}

/** A Route of the collection: its name and the summary of the version it opens as. */
export function savedRouteOf(
  routeId: string,
  name: string | null,
  savedAt: number,
  versions: readonly RouteVersion[],
): SavedRoute | null {
  const current = currentRouteVersion(versions);
  return current === null ? null : { routeId, name, savedAt, currentVersion: summaryOf(current) };
}

/** The collection's order: the Route saved last first; of two saved in one second, the later identifier first. */
export function lastSavedFirst(a: SavedRoute, b: SavedRoute): number {
  return b.savedAt - a.savedAt || (a.routeId < b.routeId ? 1 : a.routeId > b.routeId ? -1 : 0);
}

/**
 * What a person typed as a name, made into what a Route keeps: trimmed, one
 * line; nothing at all takes the name away (`null`). `invalid` for a name
 * the contract refuses — too long, or with a line break in it (`{ kind: 'invalid' }`).
 */
export function nameFromText(
  text: string,
): { readonly kind: 'name'; readonly name: string | null } | { readonly kind: 'invalid' } {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'name', name: null };
  return routeNameSchema.safeParse(trimmed).success
    ? { kind: 'name', name: trimmed }
    : { kind: 'invalid' };
}

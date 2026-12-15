/**
 * The Route Page (`EDT-7`, `CAT-1`, `RTE-19`; ADR-0007, point 2): what anyone
 * with the link reads of a Route, without an account, and the copy a person
 * takes of it into their own collection.
 *
 * A Route Page shows the current version of a Route, and only what belongs to
 * the Route itself: its stops in order with their times and Places, its
 * walking line, its Travel Mode, the date of its last edit. Nothing of the
 * request it was planned from — the Party's Profiles, the time asked for, the
 * settings — and no start or finish taken from the person's position, nor the
 * leg that touches one, nor its walking time (§4.6, rules).
 */
import { z } from 'zod';

import type { Photo } from './photos.ts';
import { geoPointSchema, type GeoPoint } from './places.ts';
import {
  MAX_OUTING_SECONDS,
  type RouteRequest,
  routePlaceSchema,
  walkingLineSchema,
} from './planning-wire.ts';
import {
  planningVersionsSchema,
  routeCharacterSchema,
  routeLegSchema,
  routeOriginSchema,
  routeStopSchema,
  travelModeSchema,
  type RouteStop,
} from './planning.ts';
import { routeNameSchema, routeVersionIdSchema, type RouteVersion } from './saved-routes.ts';

const identifierSchema = z.string().min(1).max(128);

/** An instant: whole seconds since the Unix epoch. */
const instantSchema = z.int().min(0);

/**
 * The address of a Route Page: an identifier the server draws at random when
 * it first holds the Route, so that nobody finds a page without its link.
 * It is not the Route's identifier, which a device chose.
 */
export const routePageIdSchema = z.uuid();

/** The path of the Route Page of `pageId` on the public web. */
export function routePagePath(pageId: string): string {
  return `/r/${pageId}`;
}

/** The path of the link preview's image of a Route Page: a PNG (ADR-0007, point 2). */
export function routePreviewPath(pageId: string): string {
  return `${routePagePath(pageId)}/preview.png`;
}

/**
 * A photograph of a Place with its provenance (`NFR-19`): who made it, under
 * which licence, and the page it was taken from (`photoSchema` of
 * `photos.ts`). A Route Page reads the photographs of its Places as they are
 * when it is read.
 */
export const placePhotoSchema = z.strictObject({
  placeId: identifierSchema,
  url: z.url(),
  author: z.string().min(1).max(256),
  licence: z.string().min(1).max(128),
  /** The text of the licence, where it has an address. */
  licenceUrl: z.url().nullable(),
  /** The page the photograph was taken from. */
  sourcePage: z.url(),
  /** The same photograph, wide enough for the head of a page (`photoSchema`). */
  largeUrl: z.url().optional(),
});
export type PlacePhoto = z.infer<typeof placePhotoSchema>;

/** The photograph of a Place as a Route Page lists it. */
export function placePhotoOf(placeId: string, photo: Photo): PlacePhoto {
  return {
    placeId,
    url: photo.url,
    author: photo.author,
    licence: photo.licence,
    licenceUrl: photo.licenceUrl,
    sourcePage: photo.sourcePage,
    largeUrl: photo.largeUrl,
  };
}

/**
 * A Route as its Route Page shows it, read by anyone with the link.
 *
 * - `start` and `finish` are the points the person picked on the map, which
 *   are Route data; `null` for an end taken from the person's position, which
 *   is left out.
 * - `legs` and `legLines` have one entry per leg, as in a version; the leg
 *   from a start that is left out and the leg to a finish that is left out are
 *   `null` in both, and `startAt` and `finishAt` are then the arrival at the
 *   first stop and the departure from the last, so that no walking time from
 *   the person's position is told either. A `null` line of a leg that is not
 *   left out is one the server has not drawn yet.
 * - Each stop keeps of "why it is here" only that it was pinned: the rest
 *   tells the Party's Interests. A Route edited by hand keeps its mark, not
 *   the rules it breaks, which tell the time asked for.
 */
export const sharedRouteSchema = z
  .strictObject({
    pageId: routePageIdSchema,
    /** The name the person gave the Route; `null` when it has none, and a client names it by itself. */
    name: routeNameSchema.nullable(),
    /** When the version shown was made: the date of the Route's last edit. */
    editedAt: instantSchema,
    versionId: routeVersionIdSchema,
    versions: planningVersionsSchema,
    /** When the status and the hours of its Places were last checked (`RTE-12`). */
    checkedAt: instantSchema,
    /** The time zone of its city: its times are told by the city's clock (`RTE-1`). */
    timeZone: z.string().min(1).max(64),
    origin: routeOriginSchema,
    travelMode: travelModeSchema,
    character: routeCharacterSchema,
    optionNumber: z.int().min(0),
    startAt: instantSchema,
    finishAt: instantSchema,
    start: geoPointSchema.nullable(),
    finish: geoPointSchema.nullable(),
    stops: z.array(routeStopSchema),
    legs: z.array(routeLegSchema.nullable()).min(1),
    legLines: z.array(walkingLineSchema.nullable()).min(1),
    places: z.array(routePlaceSchema),
    breaks: z.array(z.strictObject({ breakId: identifierSchema, placeId: identifierSchema })),
    /** The photographs of its Places as they are when the page is read, with their provenance. */
    photos: z.array(placePhotoSchema),
  })
  .refine((shared) => shared.legs.length === shared.stops.length + 1, {
    path: ['legs'],
    error: 'There is one leg before each stop and one after the last.',
  })
  .refine((shared) => shared.legLines.length === shared.legs.length, {
    path: ['legLines'],
    error: 'Every leg has its place in the list of lines.',
  })
  .refine((shared) => shared.start !== null || shared.legs[0] === null, {
    path: ['legs'],
    error: 'The leg from a start that is left out is left out too.',
  })
  .refine((shared) => shared.finish !== null || shared.legs[shared.legs.length - 1] === null, {
    path: ['legs'],
    error: 'The leg to a finish that is left out is left out too.',
  })
  .refine(
    (shared) =>
      shared.legs.every(
        (leg, index) => leg !== null || index === 0 || index === shared.legs.length - 1,
      ),
    { path: ['legs'], error: 'Only a leg from the start or to the finish is left out.' },
  )
  .refine(
    (shared) => shared.legs.every((leg, index) => leg !== null || shared.legLines[index] === null),
    { path: ['legLines'], error: 'A leg that is left out has no line.' },
  );
export type SharedRoute = z.infer<typeof sharedRouteSchema>;

/** Where the link of a Route of the person's collection leads: its Route Page. */
export const routePageAddressSchema = z.strictObject({ pageId: routePageIdSchema });
export type RoutePageAddress = z.infer<typeof routePageAddressSchema>;

/** The codes the read of a Route Page answers with. */
export const routePageErrorCodes = [
  /** No Route has a page at this address. */
  'planning.route-page-unknown',
  /** The Route of this page was deleted by the person who kept it. */
  'planning.route-page-deleted',
] as const;
export type RoutePageErrorCode = (typeof routePageErrorCodes)[number];

/** A Route Page as it is read: the Route it shows, or why it shows none. */
export type RoutePageRead =
  | { readonly ok: true; readonly route: SharedRoute }
  | { readonly ok: false; readonly code: RoutePageErrorCode };

/**
 * How a page of the public web, rendered on the server inside the API's
 * process (ADR-0007, point 2), reads a Route Page without a request over the
 * network: the API puts a reader at {@link ROUTE_PAGE_READER_KEY} of
 * `globalThis` when it mounts the public web. It answers what
 * `GET /api/route-pages/:pageId` answers. Without it — the development server
 * of the web — a page asks the endpoint.
 */
export interface RoutePageReader {
  read(pageId: string): Promise<RoutePageRead>;
}

/** Where on `globalThis` the API puts its {@link RoutePageReader}. */
export const ROUTE_PAGE_READER_KEY: unique symbol = Symbol.for('promenade.route-page-reader');

// ── From a version to its page ──────────────────────────────────────────────

/** A stop as a page shows it: "why it is here" only when the person pinned it. */
function sharedStop(stop: RouteStop): RouteStop {
  if (stop.type === 'break') return stop;
  return { ...stop, why: stop.why.filter((reason) => reason.feature === 'pinned') };
}

/**
 * What the Route Page of `page` shows of `version` ({@link sharedRouteSchema}):
 * the version without its request, without the rules it breaks, without
 * what "why it is here" tells of the Party, and without a start or a finish
 * taken from the person's position — the leg that touches it and its time
 * included. The server answers the page with it; the application hands a
 * Route over from it too, so that both give the same stops (`EDT-9`).
 */
export function sharedRouteOf(
  version: RouteVersion,
  page: { readonly pageId: string; readonly name: string | null; readonly timeZone: string },
  photos: SharedRoute['photos'] = [],
): SharedRoute {
  const { route, request } = version;
  const startLeftOut = request.start.kind === 'cell';
  const finishLeftOut = request.finish.kind === 'cell';
  const lastLeg = route.legs.length - 1;
  const leftOut = (index: number) =>
    (index === 0 && startLeftOut) || (index === lastLeg && finishLeftOut);
  const firstStop = route.stops[0];
  const lastStop = route.stops[route.stops.length - 1];
  const pointOf = (end: RouteVersion['request']['start']): GeoPoint | null =>
    end.kind === 'point' ? { latitude: end.latitude, longitude: end.longitude } : null;

  return {
    pageId: page.pageId,
    name: page.name,
    editedAt: version.createdAt,
    versionId: version.versionId,
    versions: version.versions,
    checkedAt: version.checkedAt,
    timeZone: page.timeZone,
    origin: route.origin,
    travelMode: route.travelMode,
    character: route.character,
    optionNumber: route.optionNumber,
    startAt: startLeftOut && firstStop !== undefined ? firstStop.arriveAt : route.startAt,
    finishAt: finishLeftOut && lastStop !== undefined ? lastStop.departAt : route.finishAt,
    start: pointOf(request.start),
    finish: pointOf(request.finish),
    stops: route.stops.map(sharedStop),
    legs: route.legs.map((leg, index) => (leftOut(index) ? null : leg)),
    legLines: version.legLines.map((line, index) => (leftOut(index) ? null : line)),
    places: version.places,
    breaks: version.breaks,
    photos,
  };
}

// ── The copy ────────────────────────────────────────────────────────────────

/** The member a copy's own request is made with: a Party of one with no Profile of anyone. */
export const COPY_MEMBER_ID = 'copy';

/**
 * Whether a request is a copy's own (`copiedVersionOf`): made of a shared
 * Route, not of what a person asked for — its time is the Route's, not a
 * budget anyone set.
 */
export function isCopiedRequest(request: RouteRequest): boolean {
  return request.members.some((member) => member.memberId === COPY_MEMBER_ID);
}

/** Where a stop of a shared Route is: its Place, or the Venue of its Break; `null` without one. */
export function locationOfSharedStop(shared: SharedRoute, stop: RouteStop): GeoPoint | null {
  const placeId =
    stop.type === 'place'
      ? stop.placeId
      : shared.breaks.find((item) => item.breakId === stop.breakId)?.placeId;
  if (placeId === undefined) return null;
  return shared.places.find((place) => place.placeId === placeId)?.location ?? null;
}

/**
 * The version of a copy of a shared Route (`CAT-1`): a first version of a new
 * Route of the person who took it, made of what the page showed and nothing
 * else. The device that takes the copy and the server that applies its entry
 * make it alike.
 *
 * Where the page left an end out, the copy's Route begins at its first stop
 * or ends at its last, with a leg of no length and no time; its request is
 * made of the Route — its city, its Travel Mode, its time, its pins, a Party
 * of one with no Interests and no Dealbreakers at normal pace — so that it
 * can be edited (`EDT-1…5`) as the person's own. It carries nothing its edits
 * are computed with: the server fills that in from the request of the copy at
 * the first edit. `null` when the Route has no point to begin or end at.
 */
export function copiedVersionOf(
  shared: SharedRoute,
  made: {
    readonly routeId: string;
    readonly versionId: string;
    readonly requestId: string;
    readonly createdAt: number;
  },
): RouteVersion | null {
  const located = shared.stops
    .map((stop) => locationOfSharedStop(shared, stop))
    .filter((point): point is GeoPoint => point !== null);
  const start = shared.start ?? located[0] ?? shared.finish;
  const finish = shared.finish ?? located[located.length - 1] ?? shared.start;
  if (start === null || finish === null) return null;

  const lastLeg = shared.legs.length - 1;
  const atPoint = (point: GeoPoint): [number, number] => [point.longitude, point.latitude];
  const durationSeconds = Math.min(
    MAX_OUTING_SECONDS,
    Math.max(1, shared.finishAt - shared.startAt),
  );

  return {
    routeId: made.routeId,
    versionId: made.versionId,
    parentVersionId: null,
    createdAt: made.createdAt,
    requestId: made.requestId,
    request: {
      cityId: shared.versions.cityVersion.cityId,
      travelMode: shared.travelMode,
      members: [{ memberId: COPY_MEMBER_ID, interests: [], dealbreakers: [], pace: 'normal' }],
      start: { kind: 'point', latitude: start.latitude, longitude: start.longitude },
      finish: { kind: 'point', latitude: finish.latitude, longitude: finish.longitude },
      when: { kind: 'at', startAt: shared.startAt },
      durationSeconds,
      goInside: true,
      unusualPercent: 50,
      excludeUnknownHours: false,
      pinnedPlaceIds: shared.stops.flatMap((stop) =>
        stop.type === 'place' && stop.why.some((reason) => reason.feature === 'pinned')
          ? [stop.placeId]
          : [],
      ),
      requestedKindIds: [],
      break: 'auto',
      optionNumber: shared.optionNumber,
    },
    versions: shared.versions,
    checkedAt: shared.checkedAt,
    route: {
      origin: shared.origin,
      travelMode: shared.travelMode,
      optionNumber: shared.optionNumber,
      character: shared.character,
      startAt: shared.startAt,
      stops: shared.stops,
      legs: shared.legs.map((leg) => leg ?? { travelSeconds: 0 }),
      finishAt: shared.finishAt,
    },
    legLines: shared.legLines.map((line, index) => {
      if (shared.legs[index] !== null) return line;
      // A leg that goes nowhere is its one position twice (`walkingLineSchema`).
      const point = atPoint(index === lastLeg && index !== 0 ? finish : start);
      return [point, point];
    }),
    violations: [],
    places: shared.places,
    breaks: shared.breaks,
  };
}

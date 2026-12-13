import {
  isCopiedRequest,
  isCustomPlace,
  type NearbyPlaces,
  type RouteChange,
  type RouteEndpoint,
  type RoutePlace,
  type RouteVersion,
  type RouteViolation,
} from '@promenade/contracts';

import type { MapPosition, MapRoute, MapStop } from '../../map';
import { kindIcon } from '../../ui/route/kind-sign';
import { distanceMeters, lineLengthMeters } from '../request/geometry';
import { nameOf, sameEnd, samePoint, type ShownOption, type ShownStop } from '../request/offered';

/**
 * A saved version of a Route as its screen shows it (`EDT-1`, `EDT-8`): the
 * same option the request screen opens, from what the version holds and with
 * no network (`ACC-2`). A leg an edit made without the network has no
 * walking line yet: it is drawn straight between its two ends until the
 * server's line arrives (ADR-0009, point 5), and says its walking time, not
 * the length of that segment.
 */

/** Where an end of a request is: its point, or the middle of its cell. */
export function positionOfEnd(end: RouteEndpoint): MapPosition {
  return end.kind === 'point'
    ? [end.longitude, end.latitude]
    : [end.centerLongitude, end.centerLatitude];
}

/** The Places of a version by identifier, the spare ones with them. */
export function placesOfVersion(version: RouteVersion): ReadonlyMap<string, RoutePlace> {
  return new Map(
    [...(version.travel?.spares ?? []), ...version.places].map((place) => [place.placeId, place]),
  );
}

/** The Place a stop of a version is at: its own, or the one its Break is taken at. */
function placeOfStop(
  version: RouteVersion,
  places: ReadonlyMap<string, RoutePlace>,
  stop: RouteVersion['route']['stops'][number],
): RoutePlace | null {
  if (stop.type === 'place') return places.get(stop.placeId) ?? null;
  const placeId = version.breaks.find((item) => item.breakId === stop.breakId)?.placeId;
  return placeId === undefined ? null : (places.get(placeId) ?? null);
}

const at = (place: RoutePlace): MapPosition => [place.location.longitude, place.location.latitude];

/**
 * Which ends of a version its screen shows, with the leg that touches each
 * (`RTE-19`, `CAT-1`). An end that stands on the Place of the stop beside it,
 * with no leg between them, is that stop: a copy of a Route whose page left
 * the end out begins at its first Place or ends at its last
 * (`copiedVersionOf`), and says no start or finish of its own — nor after an
 * edit, which walks it from that Place again. An end the person picked
 * anywhere else is shown.
 */
export function endsOfVersion(version: RouteVersion): {
  readonly start: boolean;
  readonly finish: boolean;
} {
  const { request, route } = version;
  const places = placesOfVersion(version);
  const copied = isCopiedRequest(request);
  const standsOn = (
    end: RouteEndpoint,
    stop: RouteVersion['route']['stops'][number] | undefined,
  ) => {
    if (end.kind !== 'point' || stop === undefined) return false;
    const place = placeOfStop(version, places, stop);
    return place !== null && samePoint(place.location, end);
  };
  const noLeg = (index: number) => copied || (route.legs[index]?.travelSeconds ?? 0) === 0;
  return {
    start: !(standsOn(request.start, route.stops[0]) && noLeg(0)),
    finish: !(
      standsOn(request.finish, route.stops[route.stops.length - 1]) && noLeg(route.legs.length - 1)
    ),
  };
}

/**
 * Whether the Route of a version comes back where it started, so that its
 * finish is a return: the start and the finish of its request are one point.
 * The Route screen of the application and of the web and the Route Page say
 * the same word for one version, whether a leg is drawn straight or along
 * the streets.
 */
export function returnsToStart(version: RouteVersion): boolean {
  return sameEnd(version.request.start, version.request.finish);
}

/** The walking line of every leg, a straight one where the version has none yet. */
export function linesOfVersion(version: RouteVersion): readonly (readonly MapPosition[])[] {
  const places = placesOfVersion(version);
  const stopPositions = version.route.stops.map((stop) => {
    const place = placeOfStop(version, places, stop);
    return place === null ? null : at(place);
  });
  const start = version.legLines[0]?.[0] ?? positionOfEnd(version.request.start);
  const lastLine = version.legLines[version.legLines.length - 1];
  const finish = lastLine?.[lastLine.length - 1] ?? positionOfEnd(version.request.finish);
  const points = [start, ...stopPositions, finish];
  return version.legLines.map((line, index): readonly MapPosition[] => {
    if (line !== null) return line;
    const from = points[index] ?? null;
    const to = points[index + 1] ?? null;
    return from === null || to === null ? [] : [from, to];
  });
}

/**
 * The version as the option the screen opens: its stops, legs and lines. A
 * leg is as long as its walking line; one with no line yet has no length to
 * tell — but for a leg of no time, which goes nowhere — and the Route then
 * none either, until the server's lines are taken in.
 */
export function shownOfVersion(version: RouteVersion, locale: string): ShownOption {
  const { route } = version;
  const places = placesOfVersion(version);
  const lines = linesOfVersion(version);
  const legs = route.legs.map((leg, index) => ({
    seconds: leg.travelSeconds,
    meters:
      version.legLines[index] !== null
        ? lineLengthMeters(lines[index] ?? [])
        : leg.travelSeconds === 0
          ? 0
          : null,
  }));
  return {
    optionNumber: route.optionNumber,
    character: route.character,
    startAt: route.startAt,
    finishAt: route.finishAt,
    walkMeters: legs.every((leg) => leg.meters !== null)
      ? legs.reduce((sum, leg) => sum + (leg.meters ?? 0), 0)
      : null,
    legs,
    legLines: lines.map((line) => line.map(([lng, lat]) => [lng, lat] as [number, number])),
    stops: route.stops.map((stop, index): ShownStop => {
      const id = stop.type === 'place' ? stop.placeId : stop.breakId;
      const place = placeOfStop(version, places, stop);
      const named = place === null ? { name: id, lang: locale } : nameOf(place, locale);
      return {
        id,
        order: index + 1,
        type: stop.type,
        place,
        ...named,
        arriveAt: stop.arriveAt,
        visitSeconds: stop.departAt - stop.visitStartAt,
        why: stop.type === 'place' ? stop.why : [],
        warnings: stop.type === 'place' ? stop.warnings : [],
      };
    }),
  };
}

/** The identifier of the version's Route on the map. */
export const VERSION_ROUTE = 'version';
/** The identifier of the spare Places on the map: Places that can be added. */
export const SPARES_ROUTE = 'spares';

/** The version as a Route of the map, with what `legLabel` writes on each leg. */
export function mapRouteOfVersion(
  shown: ShownOption,
  legLabel: (seconds: number) => string | null,
): MapRoute {
  return {
    id: VERSION_ROUTE,
    legLines: shown.legLines,
    legLabels: shown.legs.map((leg) => legLabel(leg.seconds)),
    emphasis: 'chosen',
    stops: shown.stops.flatMap((stop): MapStop[] =>
      stop.place === null
        ? []
        : [
            {
              id: stop.id,
              order: stop.order,
              position: at(stop.place),
              kind: stop.type,
              state: 'next',
              label: stop.name,
            },
          ],
    ),
  };
}

/**
 * The Places that can be added from the map, as marks beside the Route: the
 * spare Places the version carries that are not on it, each with the sign of
 * its kind and no number — a number is a stop's —, and the Place chosen — a
 * spare, or one a tap on the map found — with the check its row has.
 */
export function sparesOnMap(
  version: RouteVersion,
  locale: string,
  chosen: RoutePlace | null,
): MapRoute | null {
  const on = new Set(
    version.route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
  );
  const carried = addablePlaces(version).filter((place) => !on.has(place.placeId));
  const spares =
    chosen === null || carried.some((place) => place.placeId === chosen.placeId)
      ? carried
      : [...carried, chosen];
  if (spares.length === 0) return null;
  return {
    id: SPARES_ROUTE,
    legLines: [],
    emphasis: 'choices',
    stops: spares.map((place, index): MapStop => {
      const isChosen = place.placeId === chosen?.placeId;
      return {
        id: place.placeId,
        order: index + 1,
        position: at(place),
        kind: 'place',
        state: isChosen ? 'current' : 'next',
        sign: isChosen ? 'check' : kindIcon(place.kindId),
        label: nameOf(place, locale).name,
      };
    }),
  };
}

/** The spare Places of a version that are not on its Route, by name. */
export function addablePlaces(version: RouteVersion): readonly RoutePlace[] {
  const on = new Set(
    version.route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
  );
  return (version.travel?.spares ?? []).filter(
    (place) => !on.has(place.placeId) && !isCustomPlace(place.placeId),
  );
}

/** A Place of the city found near a point on the map, with how far it lies from the Route. */
export interface FoundPlace {
  readonly place: RoutePlace;
  /** The straight distance to the nearest point of the Route's walking line, in whole metres. */
  readonly fromRoute: number;
}

/**
 * The straight distance from a point to the nearest point of the lines, in
 * metres: each piece measured on a plane laid flat at the point, which is
 * true enough over the lengths of a walk.
 */
function distanceToLines(point: MapPosition, lines: readonly (readonly MapPosition[])[]): number {
  const across = Math.cos((point[1] * Math.PI) / 180);
  const flat = ([longitude, latitude]: MapPosition): readonly [number, number] => [
    (longitude - point[0]) * across,
    latitude - point[1],
  ];
  let least = Number.POSITIVE_INFINITY;
  let nearest: MapPosition = point;
  for (const line of lines) {
    for (let index = 0; index < line.length; index += 1) {
      const end = line[index];
      const begin = line[Math.max(0, index - 1)];
      if (begin === undefined || end === undefined) continue;
      const [ax, ay] = flat(begin);
      const [bx, by] = flat(end);
      const length = (bx - ax) ** 2 + (by - ay) ** 2;
      const share =
        length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / length));
      const x = ax + share * (bx - ax);
      const y = ay + share * (by - ay);
      if (x * x + y * y < least) {
        least = x * x + y * y;
        nearest = [point[0] + x / across, point[1] + y];
      }
    }
  }
  return Number.isFinite(least) ? distanceMeters(point, nearest) : Number.POSITIVE_INFINITY;
}

/**
 * What a tap on the map found (`EDT-2`), of the Places the server listed near
 * it: the Places a Route may stop at that are not on it, nearest to the tap
 * first; or `other-version` when the city has been published anew since the
 * Route was planned — a Place of the new version cannot join it, and the
 * Route is rebuilt instead.
 */
export function foundNear(
  version: RouteVersion,
  nearby: NearbyPlaces,
): { readonly kind: 'other-version' } | { readonly kind: 'places'; readonly places: FoundPlace[] } {
  if (
    nearby.cityId !== version.versions.cityVersion.cityId ||
    nearby.versionId !== version.versions.cityVersion.versionId
  ) {
    return { kind: 'other-version' };
  }
  const on = new Set(
    version.route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
  );
  const lines = linesOfVersion(version);
  return {
    kind: 'places',
    places: nearby.places.flatMap((near) => {
      if (near.role !== 'stop' || on.has(near.placeId) || near.names.length === 0) return [];
      const place: RoutePlace = {
        placeId: near.placeId,
        kindId: near.kindId,
        role: near.role,
        experience: near.experience,
        status: near.status,
        location: near.location,
        names: [...near.names],
      };
      const fromRoute = distanceToLines(at(place), lines);
      return [{ place, fromRoute: Number.isFinite(fromRoute) ? Math.round(fromRoute) : 0 }];
    }),
  };
}

/**
 * Where a Place added from the map goes: after the stop nearest to it, so that
 * the walk bends the least. A Route with no stops takes it first.
 */
export function insertionIndex(version: RouteVersion, place: RoutePlace): number {
  const places = placesOfVersion(version);
  let best = version.route.stops.length;
  let nearest = Number.POSITIVE_INFINITY;
  version.route.stops.forEach((stop, index) => {
    const own = placeOfStop(version, places, stop);
    if (own === null) return;
    const dx = own.location.longitude - place.location.longitude;
    const dy = own.location.latitude - place.location.latitude;
    const distance = dx * dx + dy * dy;
    if (distance < nearest) {
      nearest = distance;
      best = index + 1;
    }
  });
  return best;
}

/** The pinned Places of a version (`EDT-2`). */
export function pinnedOf(version: RouteVersion): ReadonlySet<string> {
  return new Set(version.travel?.problem.pinnedPlaceIds ?? version.request.pinnedPlaceIds);
}

/** The name of a Place of a version, or of the Place a Break is taken at. */
export function nameInVersion(
  version: RouteVersion,
  id: { readonly placeId: string } | { readonly breakId: string },
  locale: string,
): string {
  const places = placesOfVersion(version);
  const placeId =
    'placeId' in id
      ? id.placeId
      : version.breaks.find((item) => item.breakId === id.breakId)?.placeId;
  const place = placeId === undefined ? undefined : places.get(placeId);
  if (place !== undefined) return nameOf(place, locale).name;
  return 'placeId' in id ? id.placeId : id.breakId;
}

/** The name of the stop or the Place a violation is about; `null` for one about the whole Route. */
export function violationSubject(
  version: RouteVersion,
  violation: RouteViolation,
  locale: string,
): string | null {
  const stop = violation.stopIndex === null ? undefined : version.route.stops[violation.stopIndex];
  if (stop !== undefined) {
    return nameInVersion(
      version,
      stop.type === 'place' ? { placeId: stop.placeId } : { breakId: stop.breakId },
      locale,
    );
  }
  if (violation.candidateId === null) return null;
  return nameInVersion(version, { placeId: violation.candidateId }, locale);
}

/** The Places a change names, by name in `version` — the version it made, or its parent. */
export function changeNames(
  change: RouteChange,
  versions: readonly RouteVersion[],
  locale: string,
): { readonly name: string; readonly with?: string } {
  const named = (id: { readonly placeId: string } | { readonly breakId: string }) => {
    for (const version of versions) {
      const name = nameInVersion(version, id, locale);
      if (name !== ('placeId' in id ? id.placeId : id.breakId)) return name;
    }
    return 'placeId' in id ? id.placeId : id.breakId;
  };
  switch (change.change) {
    case 'removed':
    case 'moved':
      return {
        name: named(
          change.stop.type === 'place'
            ? { placeId: change.stop.placeId }
            : { breakId: change.stop.breakId },
        ),
      };
    case 'replaced':
      return {
        name: named({ placeId: change.placeId }),
        with: named({ placeId: change.withPlaceId }),
      };
    case 'pinned':
    case 'unpinned':
    case 'added':
    case 'custom-added':
      return { name: named({ placeId: change.placeId }) };
    case 'rebuilt':
      return { name: '' };
  }
}

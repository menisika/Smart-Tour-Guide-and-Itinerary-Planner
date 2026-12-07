import {
  isCustomPlace,
  type RouteChange,
  type RouteEndpoint,
  type RoutePlace,
  type RouteVersion,
  type RouteViolation,
} from '@promenade/contracts';

import type { MapPosition, MapRoute, MapStop } from '../../map';
import { lineLengthMeters } from '../request/geometry';
import { nameOf, type ShownOption, type ShownStop } from '../request/offered';

/**
 * A saved version of a Route as its screen shows it (`EDT-1`, `EDT-8`): the
 * same option the request screen opens, from what the version holds and with
 * no network (`ACC-2`). A leg an edit made without the network has no
 * walking line yet: it is drawn straight between its two ends until the
 * server's line arrives (ADR-0009, point 5).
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

/** The version as the option the screen opens: its stops, legs and lines. */
export function shownOfVersion(version: RouteVersion, locale: string): ShownOption {
  const { route } = version;
  const places = placesOfVersion(version);
  const lines = linesOfVersion(version);
  return {
    optionNumber: route.optionNumber,
    character: route.character,
    startAt: route.startAt,
    finishAt: route.finishAt,
    walkMeters: lines.reduce((sum, line) => sum + lineLengthMeters(line), 0),
    legs: route.legs.map((leg, index) => ({
      seconds: leg.travelSeconds,
      meters: lineLengthMeters(lines[index] ?? []),
    })),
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
 * The Places that can be added from the map, as marks drawn faint beside the
 * Route: the spare Places the version carries that are not on it.
 */
export function sparesOnMap(
  version: RouteVersion,
  locale: string,
  chosen: string | null,
): MapRoute | null {
  const on = new Set(
    version.route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
  );
  const spares = addablePlaces(version).filter((place) => !on.has(place.placeId));
  if (spares.length === 0) return null;
  return {
    id: SPARES_ROUTE,
    legLines: [],
    emphasis: 'other',
    stops: spares.map((place, index) => ({
      id: place.placeId,
      order: index + 1,
      position: at(place),
      kind: 'place',
      state: place.placeId === chosen ? 'current' : 'skipped',
      label: nameOf(place, locale).name,
    })),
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

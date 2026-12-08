import type { TravelMode } from '@promenade/contracts';

import { degreesText, type HandoverPoint, type HandoverRoute } from './route.ts';

/**
 * The map applications a Route is handed to by a link (ADR-0032, point 3):
 * each a small pure function behind one interface, with how many points one
 * link holds as its data. Adding or removing one touches nothing else
 * (`NFR-23`).
 */
export interface LinkTarget {
  /** Identifies the target to the screens, which name it in the person's language. */
  readonly id: string;
  /**
   * How many points one link holds, its starting and its final point counted
   * (ADR-0032, point 4). Where the application and a phone's browser differ
   * and a link cannot tell which will open it, the smaller number.
   */
  readonly pointsPerLink: number;
  /**
   * Whether a link may leave its starting point out, the application then
   * starting from where the person is (ADR-0032, point 2).
   */
  readonly startMayBeLeftOut: boolean;
  /**
   * The link of one part of a Route: its points in order, the first left out
   * of the link — the application starting where the person is — when
   * `fromPosition` is true.
   */
  readonly link: (part: HandoverPart, travelMode: TravelMode) => string;
}

/** A part of a Route that one link holds. */
export interface HandoverPart {
  /** Its points in order: every point after the first part begins at the point the part before ended at. */
  readonly points: readonly HandoverPoint[];
  /** The link leaves its start out, and the application starts from where the person is. */
  readonly fromPosition: boolean;
}

const latLng = (point: HandoverPoint) =>
  `${degreesText(point.latitude)},${degreesText(point.longitude)}`;
const lngLat = (point: HandoverPoint) =>
  `${degreesText(point.longitude)},${degreesText(point.latitude)}`;

/** The one point of a part, or its first and its last. */
function endsOf(part: HandoverPart): {
  readonly first: HandoverPoint;
  readonly last: HandoverPoint;
  readonly between: readonly HandoverPoint[];
} {
  const first = part.points[0];
  const last = part.points[part.points.length - 1];
  if (first === undefined || last === undefined) throw new Error('A part holds a point at least.');
  return { first, last, between: part.points.slice(1, -1) };
}

/**
 * Yandex Maps: `rtext` with the points as `latitude,longitude` separated by
 * `~`, and `rtt` for the mode — `pd` on foot
 * (https://yandex.com/dev/yandex-apps-launch-maps/doc/en/concepts/yandexmaps-web).
 * The page names no starting point that may be left out, so a link begins at
 * the first point, and a lone point is shown as a placemark (`pt`, written
 * `longitude,latitude`). It names no limit either: ten is a starting value,
 * until S1.2-06 counts what the applications take.
 */
export const yandexMaps: LinkTarget = {
  id: 'yandex',
  pointsPerLink: 10,
  startMayBeLeftOut: false,
  link(part, travelMode) {
    const { first } = endsOf(part);
    if (part.points.length === 1) {
      return `https://yandex.ru/maps/?ll=${lngLat(first)}&pt=${lngLat(first)}&z=17`;
    }
    const mode = { foot: 'pd', bicycle: 'bc', car: 'auto' }[travelMode];
    return `https://yandex.ru/maps/?rtext=${part.points.map(latLng).join('~')}&rtt=${mode}`;
  },
};

/**
 * Google Maps: the directions link of Maps URLs, `origin`, `destination`,
 * `waypoints` separated by `|` and `travelmode`
 * (https://developers.google.com/maps/documentation/urls/get-started). The
 * origin may be left out. Three waypoints between the two ends: the number
 * the documentation gives for a browser on a phone.
 */
export const googleMaps: LinkTarget = {
  id: 'google',
  pointsPerLink: 5,
  startMayBeLeftOut: true,
  link(part, travelMode) {
    const { first, last } = endsOf(part);
    const explicit = part.fromPosition ? part.points : part.points.slice(1);
    const waypoints = explicit.slice(0, -1);
    const mode = { foot: 'walking', bicycle: 'bicycling', car: 'driving' }[travelMode];
    const query = [
      'api=1',
      ...(part.fromPosition ? [] : [`origin=${latLng(first)}`]),
      `destination=${latLng(last)}`,
      ...(waypoints.length === 0 ? [] : [`waypoints=${waypoints.map(latLng).join('%7C')}`]),
      `travelmode=${mode}`,
    ];
    return `https://www.google.com/maps/dir/?${query.join('&')}`;
  },
};

/**
 * Apple Maps: the unified map URL of directions, `source`, `destination`, a
 * `waypoint` repeated for each point between them and `mode`
 * (https://developer.apple.com/documentation/mapkit/unified-map-urls, read on
 * 7 December 2026). Without `source` the directions start from where the
 * person is. The page names no limit of waypoints: five points is a starting
 * value, until S1.2-06 counts what the application takes.
 */
export const appleMaps: LinkTarget = {
  id: 'apple',
  pointsPerLink: 5,
  startMayBeLeftOut: true,
  link(part, travelMode) {
    const { first, last } = endsOf(part);
    const explicit = part.fromPosition ? part.points : part.points.slice(1);
    const waypoints = explicit.slice(0, -1);
    const mode = { foot: 'walking', bicycle: 'cycling', car: 'driving' }[travelMode];
    const query = [
      ...(part.fromPosition ? [] : [`source=${latLng(first)}`]),
      `destination=${latLng(last)}`,
      ...waypoints.map((point) => `waypoint=${latLng(point)}`),
      `mode=${mode}`,
    ];
    return `https://maps.apple.com/directions?${query.join('&')}`;
  },
};

/** The link targets, in the order "Open in…" lists them: Yandex Maps first. */
export const linkTargets: readonly LinkTarget[] = [yandexMaps, googleMaps, appleMaps];

/**
 * The parts a Route is handed to `target` in (ADR-0032, point 4): one when
 * every point fits one link, otherwise consecutive parts, each beginning at
 * the point where the one before ended. A point is never dropped. When the
 * Route begins at the person's position and the target may leave a start
 * out, the first part does, and holds one point fewer of its own.
 */
export function partsOf(
  route: Pick<HandoverRoute, 'points' | 'fromPosition'>,
  target: Pick<LinkTarget, 'pointsPerLink' | 'startMayBeLeftOut'>,
): readonly HandoverPart[] {
  const perLink = Math.max(2, Math.trunc(target.pointsPerLink));
  const { points } = route;
  if (points.length === 0) return [];
  const leavesStartOut = route.fromPosition && target.startMayBeLeftOut;

  const parts: HandoverPart[] = [];
  let from = 0;
  let room = leavesStartOut ? perLink - 1 : perLink;
  for (;;) {
    const to = Math.min(points.length - 1, from + room - 1);
    parts.push({
      points: points.slice(from, to + 1),
      fromPosition: leavesStartOut && parts.length === 0,
    });
    if (to === points.length - 1) return parts;
    from = to;
    room = perLink;
  }
}

/** The links of a Route for `target`, one per part. */
export function linksOf(route: HandoverRoute, target: LinkTarget): readonly string[] {
  return partsOf(route, target).map((part) => target.link(part, route.travelMode));
}

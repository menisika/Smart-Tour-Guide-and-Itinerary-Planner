/**
 * The links of the check: for each map application, the link of the first
 * two stops of the Route, of the first three, and so on to all of them —
 * each made by the target's own function of `@promenade/geo`, as the product
 * makes the link of one part (ADR-0032, points 3 and 4). Opening them one
 * after another on a phone finds the most stops one link holds there.
 *
 * Each link is read back here by the format its application documents, not
 * by the code that wrote it, so that a link that would not give its stops in
 * order is caught before the phone opens it.
 */
import {
  degreesText,
  type HandoverRoute,
  linkTargets,
  type LinkTarget,
  partsOf,
} from '@promenade/geo';

/** One link of the check: the first `stops` stops of the Route. */
export interface Cut {
  readonly stops: number;
  readonly link: string;
}

export interface TargetCuts {
  readonly target: LinkTarget;
  /** The link of every length, from the first two stops to all of them, in that order. */
  readonly cuts: readonly Cut[];
  /** In how many links the product hands this Route over today, by the target's data. */
  readonly partsToday: number;
}

/** The links of every length for each target, in the order "Open in…" lists the targets. */
export function cutsOf(
  route: HandoverRoute,
  targets: readonly LinkTarget[] = linkTargets,
): readonly TargetCuts[] {
  return targets.map((target) => ({
    target,
    cuts: route.points.slice(1).map((_point, index) => {
      const stops = index + 2;
      return {
        stops,
        link: target.link(
          { points: route.points.slice(0, stops), fromPosition: false },
          route.travelMode,
        ),
      };
    }),
    partsToday: partsOf(route, target).length,
  }));
}

/** A link read back: its points in order as `latitude,longitude`, and its mode. */
export interface ReadLink {
  readonly application: 'yandex' | 'google' | 'apple';
  readonly points: readonly string[];
  /** The link names no start, and the application starts from where the phone is. */
  readonly startLeftOut: boolean;
  readonly mode: string | null;
}

/** A pair of coordinates as a link writes it, checked to be two numbers. */
function pairOf(text: string, longitudeFirst = false): string {
  const parts = text.split(',');
  const [first, second] = parts.map(Number);
  if (parts.length !== 2 || !Number.isFinite(first) || !Number.isFinite(second)) {
    throw new Error(`"${text}" is no pair of coordinates.`);
  }
  return longitudeFirst ? `${parts[1] ?? ''},${parts[0] ?? ''}` : text;
}

/**
 * Reads a link by the documented format of its application:
 *
 * - Yandex Maps, `rtext` of `latitude,longitude` points joined by `~` and the
 *   mode `rtt` (https://yandex.com/dev/yandex-apps-launch-maps/doc/en/concepts/yandexmaps-web);
 * - Google Maps, `api=1`, `origin`, `waypoints` joined by `|`, `destination`
 *   and `travelmode` (https://developers.google.com/maps/documentation/urls/get-started);
 * - Apple Maps, `source`, a `waypoint` each, `destination` and `mode`
 *   (https://developer.apple.com/documentation/mapkit/unified-map-urls).
 */
export function readLink(link: string): ReadLink {
  const url = new URL(link);
  const query = url.searchParams;
  const one = (name: string) => {
    const values = query.getAll(name);
    if (values.length > 1) throw new Error(`${link} names "${name}" more than once.`);
    return values[0] ?? null;
  };

  if (url.hostname === 'yandex.ru' && url.pathname === '/maps/') {
    const rtext = one('rtext');
    if (rtext !== null) {
      return {
        application: 'yandex',
        points: rtext.split('~').map((pair) => pairOf(pair)),
        startLeftOut: false,
        mode: one('rtt'),
      };
    }
    const placemark = one('pt');
    if (placemark === null) throw new Error(`${link} has neither rtext nor pt.`);
    return {
      application: 'yandex',
      points: [pairOf(placemark, true)],
      startLeftOut: false,
      mode: null,
    };
  }

  if (url.hostname === 'www.google.com' && url.pathname === '/maps/dir/') {
    if (one('api') !== '1') throw new Error(`${link} is no Maps URL: it lacks api=1.`);
    const origin = one('origin');
    const destination = one('destination');
    if (destination === null) throw new Error(`${link} has no destination.`);
    const waypoints = one('waypoints');
    return {
      application: 'google',
      points: [
        ...(origin === null ? [] : [pairOf(origin)]),
        ...(waypoints === null ? [] : waypoints.split('|').map((pair) => pairOf(pair))),
        pairOf(destination),
      ],
      startLeftOut: origin === null,
      mode: one('travelmode'),
    };
  }

  if (url.hostname === 'maps.apple.com' && url.pathname === '/directions') {
    const source = one('source');
    const destination = one('destination');
    if (destination === null) throw new Error(`${link} has no destination.`);
    return {
      application: 'apple',
      points: [
        ...(source === null ? [] : [pairOf(source)]),
        ...query.getAll('waypoint').map((pair) => pairOf(pair)),
        pairOf(destination),
      ],
      startLeftOut: source === null,
      mode: one('mode'),
    };
  }

  throw new Error(`${link} is a link of no application the check knows.`);
}

/** The mode each application's link must name on foot. */
const ON_FOOT: Readonly<Record<ReadLink['application'], string>> = {
  yandex: 'pd',
  google: 'walking',
  apple: 'walking',
};

/** The longest link Google Maps takes (its documentation). */
export const GOOGLE_MAX_LINK_LENGTH = 2_048;

/**
 * Reads every link of the check back and says what is wrong with each: one
 * that does not give the first stops of the Route in order, starts from the
 * phone's position, names another mode than walking, or is longer than its
 * application takes. An empty list is a check passed.
 */
export function faultsOf(route: HandoverRoute, all: readonly TargetCuts[]): string[] {
  const expected = route.points.map(
    (point) => `${degreesText(point.latitude)},${degreesText(point.longitude)}`,
  );
  const faults: string[] = [];
  for (const { target, cuts } of all) {
    if (cuts.length !== Math.max(0, route.points.length - 1)) {
      faults.push(
        `${target.id}: ${String(cuts.length)} links for ${String(route.points.length)} stops.`,
      );
    }
    for (const cut of cuts) {
      const at = `${target.id}, ${String(cut.stops)} stops`;
      let read: ReadLink;
      try {
        read = readLink(cut.link);
      } catch (error) {
        faults.push(`${at}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      if (read.application !== target.id) faults.push(`${at}: a link of ${read.application}.`);
      if (read.points.join(' ') !== expected.slice(0, cut.stops).join(' ')) {
        faults.push(`${at}: gives ${read.points.join(' ')}.`);
      }
      if (read.startLeftOut) faults.push(`${at}: leaves its start out.`);
      if (route.travelMode === 'foot' && read.mode !== ON_FOOT[read.application]) {
        faults.push(`${at}: the mode is ${String(read.mode)}.`);
      }
      if (read.application === 'google' && cut.link.length > GOOGLE_MAX_LINK_LENGTH) {
        faults.push(`${at}: ${String(cut.link.length)} characters.`);
      }
    }
  }
  return faults;
}

/** How many stops a link that leaves the start out holds on the page: few enough for every limit. */
export const FROM_HERE_STOPS = 4;

/** A link that leaves the start out, of each target that may: the application begins where the phone is. */
export interface FromHere {
  readonly target: LinkTarget;
  readonly stops: number;
  readonly link: string;
}

/** The links that leave the start out (ADR-0032, point 2), with the first few stops. */
export function fromHereOf(
  route: HandoverRoute,
  targets: readonly LinkTarget[] = linkTargets,
): readonly FromHere[] {
  const stops = Math.min(FROM_HERE_STOPS, route.points.length);
  if (stops === 0) return [];
  return targets
    .filter((target) => target.startMayBeLeftOut)
    .map((target) => ({
      target,
      stops,
      link: target.link(
        { points: route.points.slice(0, stops), fromPosition: true },
        route.travelMode,
      ),
    }));
}

/** What is wrong with a link that leaves the start out: an empty list is a check passed. */
export function fromHereFaults(route: HandoverRoute, links: readonly FromHere[]): string[] {
  const expected = route.points.map(
    (point) => `${degreesText(point.latitude)},${degreesText(point.longitude)}`,
  );
  return links.flatMap(({ target, stops, link }) => {
    const read = readLink(link);
    const at = `${target.id}, from here to stop ${String(stops)}`;
    return [
      ...(read.startLeftOut ? [] : [`${at}: names a start.`]),
      ...(read.points.join(' ') === expected.slice(0, stops).join(' ')
        ? []
        : [`${at}: gives ${read.points.join(' ')}.`]),
    ];
  });
}

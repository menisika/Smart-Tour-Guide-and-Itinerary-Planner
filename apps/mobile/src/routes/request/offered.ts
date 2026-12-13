import type {
  OfferedRoute,
  RouteCharacter,
  RouteEndpoint,
  RoutePlace,
  PlanningVersions,
  RouteResponse,
  StopReason,
  StopWarning,
} from '@promenade/contracts';

import type { MapBounds, MapPosition, MapRoute, MapStop } from '../../map';
import { boundsOfPositions, lineLengthMeters, withMargin } from './geometry';

/**
 * The Routes offered in answer to a request, as the screen shows them: every
 * stop with its Place, every option with its measures, and each as a Route of
 * the map (`RTE-7`, `RTE-9`, `RTE-13`, `RTE-19`). Pure functions of the
 * answers of the API; nothing here asks for anything.
 */

/** Everything the answers so far said: the first options, and each "another option" after them. */
export interface Offer {
  /** The options shown, in ascending order of their number. */
  readonly routes: readonly OfferedRoute[];
  readonly places: ReadonlyMap<string, RoutePlace>;
  /** The Place each Break is taken at, by the identifier of the Break. */
  readonly breakPlaces: ReadonlyMap<string, string>;
  /** When the status and the hours of the Places were last re-checked (`RTE-12`). */
  readonly checkedAt: number;
  /**
   * What each option was offered in, by its number: the stored request and
   * the data versions of the answer that carried it — what saving the option
   * names (`EDT-6`). "Another option" is answered with a request of its own.
   */
  readonly answers: ReadonlyMap<number, OfferingAnswer>;
}

/** The answer an option was offered in. */
export interface OfferingAnswer {
  readonly requestId: string;
  readonly versions: PlanningVersions;
  readonly checkedAt: number;
}

/** The offer of a first answer with options. */
export function offerOf(response: RouteResponse, routes: readonly OfferedRoute[]): Offer {
  return {
    routes,
    places: new Map(response.places.map((place) => [place.placeId, place])),
    breakPlaces: new Map(response.breaks.map((item) => [item.breakId, item.placeId])),
    checkedAt: response.checkedAt,
    answers: new Map(
      routes.map((offered) => [
        offered.route.optionNumber,
        {
          requestId: response.requestId,
          versions: response.versions,
          checkedAt: response.checkedAt,
        },
      ]),
    ),
  };
}

/** An offer with one more answer added to it: "another option" (`RTE-8`). */
export function offerWith(
  offer: Offer,
  response: RouteResponse,
  routes: readonly OfferedRoute[],
): Offer {
  const more = offerOf(response, routes);
  const shown = new Set(offer.routes.map((offered) => offered.route.optionNumber));
  return {
    routes: [
      ...offer.routes,
      ...routes.filter((offered) => !shown.has(offered.route.optionNumber)),
    ].sort((a, b) => a.route.optionNumber - b.route.optionNumber),
    places: new Map([...offer.places, ...more.places]),
    breakPlaces: new Map([...offer.breakPlaces, ...more.breakPlaces]),
    checkedAt: more.checkedAt,
    // An option already shown keeps the answer it was shown in.
    answers: new Map([...more.answers, ...offer.answers]),
  };
}

/** The number "another option" asks for: the one after the last option shown. */
export function nextOptionNumber(offer: Offer): number {
  return offer.routes.reduce((last, offered) => Math.max(last, offered.route.optionNumber), -1) + 1;
}

/**
 * The name of a Place in the language of the person where the data has it,
 * and its first name — the local one — otherwise (`I18N-2`). The second value
 * is the language the name is in, for a screen reader.
 */
export function nameOf(
  place: RoutePlace,
  locale: string,
): { readonly name: string; readonly lang: string } {
  const language = locale.toLowerCase().split('-')[0];
  const found =
    place.names.find((item) => item.locale.toLowerCase() === locale.toLowerCase()) ??
    place.names.find((item) => item.locale.toLowerCase().split('-')[0] === language) ??
    place.names[0];
  return found === undefined
    ? { name: place.placeId, lang: locale }
    : { name: found.name, lang: found.locale };
}

/** A stop of an option, with what a row and a mark on the map show of it. */
export interface ShownStop {
  /** The Place of the stop, or the option of the Break: what the map names the mark by. */
  readonly id: string;
  /** Its number on the Route, from 1. */
  readonly order: number;
  readonly type: 'place' | 'break';
  /** The Place of the stop, or the Place the Break is taken at; `null` when the answer does not hold it. */
  readonly place: RoutePlace | null;
  readonly name: string;
  /** The language `name` is in. */
  readonly lang: string;
  readonly arriveAt: number;
  /** From the start of the visit to leaving. */
  readonly visitSeconds: number;
  /** Why it is here, the leading feature first (`RTE-9`); none for a Break. */
  readonly why: readonly StopReason[];
  readonly warnings: readonly StopWarning[];
}

/**
 * The theme that leads more than one stop to the Route, the one that leads
 * most: it is said once above the list, and each of its stops keeps only its
 * sign, so that the lines under the names say what differs.
 */
export function sharedTheme(
  stops: readonly ShownStop[],
): { readonly themeId: string; readonly count: number } | null {
  const counts = new Map<string, number>();
  for (const stop of stops) {
    if (stop.type === 'break') continue;
    const lead = stop.why[0];
    if (lead?.feature === 'theme') counts.set(lead.themeId, (counts.get(lead.themeId) ?? 0) + 1);
  }
  let shared: { themeId: string; count: number } | null = null;
  for (const [themeId, count] of counts) {
    if (count > 1 && (shared === null || count > shared.count)) shared = { themeId, count };
  }
  return shared;
}

/** A leg of a Route: how long the walk takes and how long its line is. */
export interface ShownLeg {
  readonly seconds: number;
  /**
   * The length of its walking line, in metres; `null` while the leg has none
   * yet and is drawn straight (ADR-0009, point 5): the straight segment is no
   * measure of the walk.
   */
  readonly meters: number | null;
}

/** An option, with its measures. */
export interface ShownOption {
  readonly optionNumber: number;
  readonly character: RouteCharacter;
  readonly startAt: number;
  readonly finishAt: number;
  /** The length of the walking lines of all its legs, in metres; `null` while a leg has no line yet. */
  readonly walkMeters: number | null;
  readonly stops: readonly ShownStop[];
  /** The leg to each stop, then the one to the finish: one more than the stops. */
  readonly legs: readonly ShownLeg[];
  readonly legLines: OfferedRoute['legLines'];
}

export function shownOptions(offer: Offer, locale: string): readonly ShownOption[] {
  return offer.routes.map(({ route, legLines }) => ({
    optionNumber: route.optionNumber,
    character: route.character,
    startAt: route.startAt,
    finishAt: route.finishAt,
    walkMeters: legLines.reduce((sum, line) => sum + lineLengthMeters(line), 0),
    legs: route.legs.map((leg, index) => ({
      seconds: leg.travelSeconds,
      meters: lineLengthMeters(legLines[index] ?? []),
    })),
    legLines,
    stops: route.stops.map((stop, index): ShownStop => {
      const id = stop.type === 'place' ? stop.placeId : stop.breakId;
      const placeId = stop.type === 'place' ? stop.placeId : offer.breakPlaces.get(stop.breakId);
      const place = (placeId === undefined ? undefined : offer.places.get(placeId)) ?? null;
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
  }));
}

/** The identifier of an option as a Route of the map. */
export function mapRouteId(optionNumber: number): string {
  return `option-${optionNumber}`;
}

/** The option a Route of the map is, or `null` for an identifier that is none. */
export function optionOfMapRoute(routeId: string): number | null {
  const match = /^option-(\d+)$/.exec(routeId);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/**
 * The options as Routes of the map (`RTE-19`): each as its stops in order
 * with the walking line of every leg, and on the chosen one what
 * `legLabel` writes on each leg — its walking time. The chosen one is drawn
 * in full and comes last, so that it lies over the others.
 */
export function mapRoutesOf(
  options: readonly ShownOption[],
  chosen: number,
  legLabel: (leg: ShownLeg) => string | null = () => null,
): readonly MapRoute[] {
  const routes = options.map((option): MapRoute => ({
    id: mapRouteId(option.optionNumber),
    legLines: option.legLines,
    ...(option.optionNumber === chosen ? { legLabels: option.legs.map(legLabel) } : {}),
    emphasis: option.optionNumber === chosen ? 'chosen' : 'other',
    stops: option.stops.flatMap((stop): MapStop[] =>
      stop.place === null
        ? []
        : [
            {
              id: stop.id,
              order: stop.order,
              position: [stop.place.location.longitude, stop.place.location.latitude],
              kind: stop.type,
              state: 'next',
              label: stop.name,
            },
          ],
    ),
  }));
  return [...routes].sort(
    (a, b) => Number(a.emphasis === 'chosen') - Number(b.emphasis === 'chosen'),
  );
}

/** How near two coordinates are taken to be one point: about a centimetre. */
const SAME_POINT_DEGREES = 1e-7;

/** Whether two points are one. */
export function samePoint(
  a: { readonly latitude: number; readonly longitude: number },
  b: { readonly latitude: number; readonly longitude: number },
): boolean {
  return (
    Math.abs(a.latitude - b.latitude) < SAME_POINT_DEGREES &&
    Math.abs(a.longitude - b.longitude) < SAME_POINT_DEGREES
  );
}

/**
 * Whether the start and the finish of a request are one point — the same
 * point picked on the map, or the same cell of the person's position — so
 * that the Route comes back where it started and its finish is a return.
 * Told from the request, never from the ends of the line drawn: a leg drawn
 * straight begins at the point asked for, a leg the server drew at the
 * street node nearest to it.
 */
export function sameEnd(start: RouteEndpoint, finish: RouteEndpoint): boolean {
  if (start.kind === 'point' && finish.kind === 'point') return samePoint(start, finish);
  if (start.kind === 'cell' && finish.kind === 'cell') {
    return samePoint(
      { latitude: start.centerLatitude, longitude: start.centerLongitude },
      { latitude: finish.centerLatitude, longitude: finish.centerLongitude },
    );
  }
  return false;
}

/** Where an option starts and where it ends: the two ends of its walking line. */
export function endsOf(option: ShownOption): {
  readonly start: MapPosition | null;
  readonly finish: MapPosition | null;
} {
  const first = option.legLines[0];
  const last = option.legLines[option.legLines.length - 1];
  return { start: first?.[0] ?? null, finish: last?.[last.length - 1] ?? null };
}

/** What the map shows for an option: its whole line and every stop, with room around them. */
export function boundsOfOption(option: ShownOption): MapBounds | null {
  const positions = [
    ...option.legLines.flat(),
    ...option.stops.flatMap((stop): MapPosition[] =>
      stop.place === null ? [] : [[stop.place.location.longitude, stop.place.location.latitude]],
    ),
  ];
  const bounds = boundsOfPositions(positions);
  return bounds === null ? null : withMargin(bounds, 0.12);
}

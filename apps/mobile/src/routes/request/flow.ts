import type {
  CityListing,
  InfeasibleReason,
  Relaxation,
  RouteEndpoint,
  RoutePlace,
  RouteRequest,
  RouteResponse,
} from '@promenade/contracts';

import type { ApiAnswer } from '../../api/endpoint';
import type { MapBounds, MapPosition } from '../../map';
import { boundaryHolds, boundsOfBoundary, cityNearest, isPublished, withMargin } from './geometry';
import { offerOf, offerWith, type Offer } from './offered';
import type { RequestForm, Where } from './request-form';

/**
 * The steps of the request screen and what moves it from one to the next: the
 * answers of the API read into what the person sees. Pure functions; the
 * screen holds the state and does the asking.
 */

/** What became of asking for "another option" (`RTE-7`, `RTE-8`). */
export type More =
  | { readonly kind: 'idle' }
  | { readonly kind: 'asking' }
  /** No further Route differs enough from those shown: said quietly, and not asked again. */
  | { readonly kind: 'none' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'refused'; readonly code: string; readonly retryAfterSeconds: number | null };

export type Stage =
  /** The form of the request. */
  | { readonly kind: 'form' }
  /** The request is sent and not answered yet. */
  | { readonly kind: 'building' }
  | {
      readonly kind: 'options';
      readonly offer: Offer;
      /** The number of the option being looked at. */
      readonly chosen: number;
      /** The chosen option is opened: its stops, with the reason and the warnings of each. */
      readonly opened: boolean;
      readonly more: More;
    }
  | {
      readonly kind: 'infeasible';
      readonly reason: InfeasibleReason;
      readonly relaxations: readonly Relaxation[];
      /** When the Party would have left: what "start an hour later" is counted from. */
      readonly startAt: number;
      readonly places: ReadonlyMap<string, RoutePlace>;
    }
  /**
   * An end of the request lies where no Route is planned: with `cityId`, the
   * `end` that lies outside that city, `null` when the device cannot tell
   * which (both lie in it, and one is too far from its streets); without, the
   * start is outside every city with data.
   */
  | { readonly kind: 'nowhere'; readonly cityId: string | null; readonly end: OutsideEnd | null }
  /** The API could not be reached. */
  | { readonly kind: 'offline' }
  | { readonly kind: 'refused'; readonly code: string; readonly retryAfterSeconds: number | null };

/** Which end of a request lies outside its city: the one the person is asked to move. */
export type OutsideEnd = 'start' | 'finish' | 'both';

/** The code the API refuses a start or a finish outside its city with (specification §4.5). */
const OUTSIDE_ANY_CITY = 'planning.outside-any-city';

function positionOf(endpoint: RouteEndpoint): MapPosition {
  return endpoint.kind === 'cell'
    ? [endpoint.centerLongitude, endpoint.centerLatitude]
    : [endpoint.longitude, endpoint.latitude];
}

/**
 * The end of a request that lies outside its city, told by the boundary of
 * the city: the API refuses either end with the same code. A round trip has
 * one end to move, its start; `null` when both lie inside the boundary and
 * the device cannot tell which is too far from a street.
 */
export function outsideEnd(request: RouteRequest, city: CityListing): OutsideEnd | null {
  const start = positionOf(request.start);
  const finish = positionOf(request.finish);
  const startOut = !boundaryHolds(city.boundary, start);
  const finishOut = !boundaryHolds(city.boundary, finish);
  const loop = start[0] === finish[0] && start[1] === finish[1];
  if (startOut && (finishOut || loop)) return loop ? 'start' : 'both';
  if (startOut) return 'start';
  return finishOut ? 'finish' : null;
}

/**
 * The step an answer to the first options of a request leads to; `city` is
 * the city the request was sent for, when the device holds it, and `nearMe`
 * whether the person left the city to their start. A start of "near me" the
 * server refuses is outside every city: the person never chose the one it
 * was sent to, and is told that the service does not work there yet.
 */
export function stageOfAnswer(
  answer: ApiAnswer<RouteResponse>,
  request?: RouteRequest,
  city?: CityListing | null,
  nearMe = false,
): Stage {
  if (answer.kind === 'unreachable') return { kind: 'offline' };
  if (answer.kind === 'refused') {
    if (answer.code !== OUTSIDE_ANY_CITY) {
      return { kind: 'refused', code: answer.code, retryAfterSeconds: answer.retryAfterSeconds };
    }
    if (request === undefined || city === undefined || city === null) {
      return { kind: 'nowhere', cityId: null, end: 'start' };
    }
    const end = outsideEnd(request, city);
    return nearMe && (end === 'start' || end === 'both')
      ? { kind: 'nowhere', cityId: null, end: 'start' }
      : { kind: 'nowhere', cityId: city.cityId, end };
  }

  const response = answer.data;
  const first = response.answer.outcome === 'options' ? response.answer.routes[0] : undefined;
  if (response.answer.outcome === 'options' && first !== undefined) {
    return {
      kind: 'options',
      offer: offerOf(response, response.answer.routes),
      chosen: first.route.optionNumber,
      opened: false,
      more: { kind: 'idle' },
    };
  }
  if (response.answer.outcome === 'infeasible') {
    return {
      kind: 'infeasible',
      reason: response.answer.reason,
      relaxations: response.answer.relaxations,
      startAt: response.startAt,
      places: new Map(response.places.map((place) => [place.placeId, place])),
    };
  }
  // Option number 0 never answers "no further option": a server that does is not the one this client knows.
  return { kind: 'refused', code: 'server.unexpected', retryAfterSeconds: null };
}

/**
 * The options after an answer to "another option": the new one is added to
 * those shown and becomes the one looked at; when there is none, or the
 * asking failed, the options shown stay as they are and `more` says why.
 */
export function withAnotherOption(
  stage: Extract<Stage, { kind: 'options' }>,
  answer: ApiAnswer<RouteResponse>,
): Extract<Stage, { kind: 'options' }> {
  if (answer.kind === 'unreachable') return { ...stage, more: { kind: 'offline' } };
  if (answer.kind === 'refused') {
    return {
      ...stage,
      more: { kind: 'refused', code: answer.code, retryAfterSeconds: answer.retryAfterSeconds },
    };
  }
  const response = answer.data;
  const added = response.answer.outcome === 'options' ? response.answer.routes[0] : undefined;
  if (response.answer.outcome !== 'options' || added === undefined) {
    return { ...stage, more: { kind: 'none' } };
  }
  return {
    ...stage,
    offer: offerWith(stage.offer, response, response.answer.routes),
    chosen: added.route.optionNumber,
    opened: false,
    more: { kind: 'idle' },
  };
}

/** The cities a Route can be asked for in. */
export function publishedCities(cities: readonly CityListing[]): readonly CityListing[] {
  return cities.filter(isPublished);
}

/**
 * The city a request is for: the one the person chose, or — for "near me" —
 * the one its start is in, else the one nearest to it, so that the server,
 * which knows the streets, judges a start just past a boundary as it does
 * for a city the person chose. `null` where no city is published.
 */
export function cityOfRequest(
  form: RequestForm,
  cities: readonly CityListing[],
  position: MapPosition | null,
): CityListing | null {
  const { where } = form;
  if (where.kind !== 'near-me') {
    return publishedCities(cities).find((city) => city.cityId === where.cityId) ?? null;
  }
  const from = form.start.kind === 'picked' ? form.start.position : position;
  return from === null ? null : cityNearest(cities, from);
}

/** A few hundred metres around a position: what the map shows for "near me". */
export function boundsAround(position: MapPosition): MapBounds {
  return withMargin([position[0], position[1], position[0], position[1]], 3);
}

/**
 * What the map shows while the request is being stated: the area or the city
 * the person chose; for "near me" the surroundings of the person, and until
 * the position is known the city `fallback`.
 */
export function boundsOfForm(
  where: Where,
  cities: readonly CityListing[],
  position: MapPosition | null,
  fallback: CityListing | null,
): MapBounds | null {
  if (where.kind === 'near-me') {
    if (position !== null) return boundsAround(position);
    return fallback === null ? null : boundsOfBoundary(fallback.boundary);
  }
  const city = cities.find((item) => item.cityId === where.cityId);
  if (city === undefined) return null;
  const area =
    where.kind === 'area' ? city.areas.find((item) => item.areaId === where.areaId) : undefined;
  return boundsOfBoundary((area ?? city).boundary);
}

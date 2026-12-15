import {
  routeResponseSchema,
  type CityList,
  type CityListing,
  type CityMapAddress,
  type OfferedRoute,
  type PlaceStop,
  type RouteCharacter,
  type RoutePlace,
  type RouteRequest,
  type RouteRequestAnswer,
  type RouteResponse,
} from '@promenade/contracts';

import type { ApiAnswer } from '../../../api/endpoint';
import type { PlanningApi } from '../../../api/planning';
import type { PositionAnswer, PositionSource } from '../position';

/**
 * Answers of the planning API for the tests of the request screen: a small
 * invented town, Routes in it, and a double of the API that hands them out
 * and remembers what it was asked. Everything is held to the schemas of
 * `contracts`, so that a test never passes on an answer the server could not
 * give. The names a Place has in the first language of the town are written
 * in Latin letters here: what matters to a test is which name is shown.
 */

/** 09:00 by the clock of the town, which is three hours east of Greenwich. */
export const START_AT = Date.UTC(2026, 11, 3, 6, 0) / 1000;
export const TOWN_TIME_ZONE = 'Etc/GMT-3';

const ring = (west: number, south: number, east: number, north: number): [number, number][] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];

export const town: CityListing = {
  cityId: 'a-town',
  names: [
    { locale: 'ru', name: 'Gorodok' },
    { locale: 'en', name: 'A Town' },
  ],
  regionId: 'a-region',
  timeZone: TOWN_TIME_ZONE,
  languages: ['ru', 'en'],
  boundary: { type: 'MultiPolygon', coordinates: [[ring(2, 1, 2.012, 1.011)]] },
  versionId: 'version-1',
  areas: [
    {
      areaId: 'a-town-gardens',
      names: [
        { locale: 'ru', name: 'Sady' },
        { locale: 'en', name: 'The Gardens' },
      ],
      boundary: { type: 'MultiPolygon', coordinates: [[ring(2, 1.006, 2.012, 1.011)]] },
    },
    {
      areaId: 'a-town-old-quarter',
      names: [
        { locale: 'ru', name: 'Stary kvartal' },
        { locale: 'en', name: 'The Old Quarter' },
      ],
      boundary: { type: 'MultiPolygon', coordinates: [[ring(2.002, 1.002, 2.008, 1.006)]] },
    },
  ],
};

/** A city of the base whose data is not published yet: it cannot be asked for. */
export const unreadyTown: CityListing = {
  ...town,
  cityId: 'a-town-to-come',
  names: [
    { locale: 'ru', name: 'Budushchy gorodok' },
    { locale: 'en', name: 'A Town to Come' },
  ],
  versionId: null,
  areas: [],
  boundary: { type: 'MultiPolygon', coordinates: [[ring(5, 5, 5.01, 5.01)]] },
};

export const cityList: CityList = { cities: [unreadyTown, town] };

export const townMap: CityMapAddress = {
  cityId: town.cityId,
  versionId: 'version-1',
  archiveUrl: 'http://127.0.0.1:8333/promenade-public/a-town.pmtiles',
  attribution: '© OpenStreetMap contributors',
};

/** A point inside the town, and one outside every city. */
export const inTown: readonly [number, number] = [2.006, 1.005];
export const outOfTown: readonly [number, number] = [40, 40];

/** The photograph of the garden, with its provenance (`KNW-17`, `NFR-19`). */
export const GARDEN_PHOTO = {
  url: 'https://photos.promenade.test/garden-330.jpg',
  largeUrl: 'https://photos.promenade.test/garden-1280.jpg',
  author: 'A. Photographer',
  licence: 'CC0',
  licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  sourcePage: 'https://photos.promenade.test/File:Garden.jpg',
} as const;

export const places: readonly RoutePlace[] = [
  {
    placeId: 'place-1',
    kindId: 'park',
    role: 'stop',
    experience: 'outside',
    status: 'open',
    location: { latitude: 1.0074, longitude: 2.0025 },
    names: [
      { locale: 'ru', name: 'Botanichesky sad' },
      { locale: 'en', name: 'Botanical Garden' },
    ],
    // Its photograph, as the server names it with the Place (S1.11-01); the other Places have none.
    photo: GARDEN_PHOTO,
  },
  {
    placeId: 'place-2',
    kindId: 'museum',
    role: 'stop',
    experience: 'inside',
    status: 'open',
    location: { latitude: 1.0062, longitude: 2.0072 },
    names: [
      { locale: 'ru', name: 'Muzey chasov' },
      { locale: 'en', name: 'Museum of Clocks' },
    ],
  },
  {
    placeId: 'place-3',
    kindId: 'theatre',
    role: 'stop',
    experience: 'inside',
    status: 'temporarily-closed',
    location: { latitude: 1.0053, longitude: 2.0062 },
    // The local name only: what a person reads when the data has no name in their language.
    names: [{ locale: 'ru', name: 'Letny teatr' }],
  },
  {
    placeId: 'place-4',
    kindId: 'venue',
    role: 'near-route',
    experience: 'inside',
    status: 'open',
    location: { latitude: 1.0049, longitude: 2.0051 },
    names: [
      { locale: 'ru', name: 'Kofeynya u mosta' },
      { locale: 'en', name: 'Coffee by the Bridge' },
    ],
  },
];

const MINUTE = 60;

/** A stop at a Place, a number of minutes after the start, for a number of minutes. */
function at(
  placeId: string,
  afterMinutes: number,
  forMinutes: number,
  more: Partial<Pick<PlaceStop, 'why' | 'warnings'>> = {},
): PlaceStop {
  const arriveAt = START_AT + afterMinutes * MINUTE;
  return {
    type: 'place',
    placeId,
    arriveAt,
    visitStartAt: arriveAt,
    departAt: arriveAt + forMinutes * MINUTE,
    warnings: [],
    why: [{ feature: 'popular', contribution: 100 }],
    ...more,
  };
}

/** The walking line of a leg: a few positions between two points. */
const line = (...positions: [number, number][]): [number, number][] => positions;

const start: [number, number] = [inTown[0], inTown[1]];

/** The first option: three Places and a Break, each warning and each kind of reason among them. */
export function classicRoute(optionNumber = 0): OfferedRoute {
  return offered(optionNumber, 'classic', 150, [
    at('place-1', 10, 30, {
      why: [
        { feature: 'theme', themeId: 'nature', contribution: 400 },
        { feature: 'popular', contribution: 100 },
      ],
    }),
    at('place-2', 50, 30, {
      why: [{ feature: 'off-the-beaten-path', contribution: 50 }],
      warnings: ['unknown-hours'],
    }),
    {
      type: 'break',
      breakId: 'break-1',
      arriveAt: START_AT + 90 * MINUTE,
      visitStartAt: START_AT + 90 * MINUTE,
      departAt: START_AT + 110 * MINUTE,
    },
    at('place-3', 120, 20, { why: [{ feature: 'pinned' }], warnings: ['temporarily-closed'] }),
  ]);
}

/** Another option of another character: two Places. */
export function otherRoute(optionNumber: number, character: RouteCharacter): OfferedRoute {
  return offered(optionNumber, character, 120, [at('place-2', 15, 40), at('place-1', 70, 30)]);
}

function offered(
  optionNumber: number,
  character: RouteCharacter,
  totalMinutes: number,
  stops: OfferedRoute['route']['stops'],
): OfferedRoute {
  const byId = new Map(places.map((place) => [place.placeId, place]));
  const positionOf = (stop: (typeof stops)[number]): [number, number] => {
    const place = byId.get(stop.type === 'place' ? stop.placeId : 'place-4');
    return place === undefined ? start : [place.location.longitude, place.location.latitude];
  };
  const points = [start, ...stops.map(positionOf), start];
  const legLines = points.slice(1).map((to, index) => {
    const from = points[index] ?? start;
    return line(from, [(from[0] + to[0]) / 2, from[1]], to);
  });
  return {
    route: {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber,
      character,
      startAt: START_AT,
      stops,
      legs: legLines.map(() => ({ travelSeconds: 5 * MINUTE })),
      finishAt: START_AT + totalMinutes * MINUTE,
    },
    legLines,
  };
}

/** An answer of the API with what its Routes name, held to the schema of `contracts`. */
export function response(answer: RouteRequestAnswer): RouteResponse {
  const routes = answer.outcome === 'options' ? answer.routes : [];
  const named = new Set(
    routes.flatMap(({ route }) =>
      route.stops.map((stop) => (stop.type === 'place' ? stop.placeId : 'place-4')),
    ),
  );
  const hasBreak = routes.some(({ route }) => route.stops.some((stop) => stop.type === 'break'));
  return routeResponseSchema.parse({
    requestId: '0d5a1c9e-6c1f-4b7e-9a57-3f2f6f1f0a11',
    versions: {
      cityVersion: { cityId: town.cityId, versionId: 'version-1' },
      scoreVersions: ['scores-1'],
      plannerConfigId: 'planner-1',
    },
    startAt: START_AT,
    checkedAt: START_AT - 8 * MINUTE,
    answer,
    places: places.filter((place) => named.has(place.placeId)),
    breaks: hasBreak ? [{ breakId: 'break-1', placeId: 'place-4' }] : [],
  });
}

export const ok = <Data>(data: Data): ApiAnswer<Data> => ({ kind: 'ok', data });
export const refused = (code: string, retryAfterSeconds: number | null = null) =>
  ({ kind: 'refused', code, retryAfterSeconds }) as const;
export const unreachable = { kind: 'unreachable' } as const;

/** The first options of a request: three Routes of distinct character. */
export const threeOptions = (): ApiAnswer<RouteResponse> =>
  ok(
    response({
      outcome: 'options',
      routes: [classicRoute(0), otherRoute(1, 'unusual'), otherRoute(2, 'relaxed')],
    }),
  );

export interface PlanningDouble extends PlanningApi {
  /** Every Route request the screen sent, in order. */
  readonly sent: RouteRequest[];
  /** How often the list of cities was asked for. */
  readonly asked: { cities: number };
}

/**
 * A double of the planning API: the cities and the map of the town, and for
 * a Route request whatever `answerRoutes` says — by default the first options
 * for option number 0 and "no further option" after them.
 */
export function planningDouble(
  answerRoutes: (
    request: RouteRequest,
    sent: readonly RouteRequest[],
  ) => ApiAnswer<RouteResponse> | Promise<ApiAnswer<RouteResponse>> = (request) =>
    request.optionNumber === 0 ? threeOptions() : ok(response({ outcome: 'no-further-option' })),
  cities: () => ApiAnswer<CityList> = () => ok(cityList),
  placesNear: PlanningApi['placesNear'] = () =>
    Promise.resolve(ok({ cityId: 'city-1', versionId: 'version-1', places: [] })),
): PlanningDouble {
  const sent: RouteRequest[] = [];
  const asked = { cities: 0 };
  return {
    sent,
    asked,
    cities: () => {
      asked.cities += 1;
      return Promise.resolve(cities());
    },
    cityMap: () => Promise.resolve(ok(townMap)),
    routes: (request) => {
      sent.push(request);
      return Promise.resolve(answerRoutes(request, sent));
    },
    placesNear,
  };
}

/** A device that says where it is, refuses, or cannot tell; `asked` counts the questions. */
export function positionDouble(
  answer: PositionAnswer,
  allowed = false,
): PositionSource & { readonly asked: { locate: number } } {
  const asked = { locate: 0 };
  return {
    asked,
    allowed: () => Promise.resolve(allowed),
    locate: () => {
      asked.locate += 1;
      return Promise.resolve(answer);
    },
  };
}

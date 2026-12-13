import type { MapArea, MapPosition, MapRoute, MapStop } from './map-view.types';
import { clearWords, onScreen, type Box } from './spread';

/**
 * What the product draws over the base map, as the data of the style's
 * `route` source: the walking line of every leg of every Route shown
 * (`RTE-19`), and the walking time written on each leg of the Route being
 * looked at. Each feature says which `part` it is, and the layers of the
 * approved style pick theirs by it (design/system/live-map.js is the
 * reference).
 *
 * The stops, the start and the finish are not here: they are marks of the
 * design system standing on the map (`marks.tsx`), which a screen reader can
 * name and which stand over the drawing.
 */

/**
 * - `ahead` — a leg of the Route being looked at;
 * - `other` — a leg of an option offered beside it;
 * - `mark` — what is written on the line: the walking time of a leg;
 * - `outside` — the world outside a city, dimmed;
 * - `edge` — the boundary of that city.
 */
export type RoutePart = 'ahead' | 'other' | 'mark' | 'outside' | 'edge';

export interface RouteFeature {
  type: 'Feature';
  properties: { part: RoutePart; route?: string; clock?: string };
  geometry:
    | { type: 'LineString'; coordinates: [number, number][] }
    | { type: 'MultiLineString'; coordinates: [number, number][][] }
    | { type: 'Polygon'; coordinates: [number, number][][] }
    | { type: 'Point'; coordinates: [number, number] };
}

/** A GeoJSON feature collection, written out so that both renderers take it as it is. */
export interface RouteCollection {
  type: 'FeatureCollection';
  features: RouteFeature[];
}

export interface Drawn {
  readonly routes?: readonly MapRoute[] | undefined;
  /** A city whose edge is drawn, with the world outside it dimmed. */
  readonly area?: MapArea | null | undefined;
  /** The walking times left out, each by `wordKey`: they would stand on a mark or on one another. */
  readonly hidden?: ReadonlySet<string> | undefined;
}

/** What names the walking time of a leg: its Route and the leg's place in it. */
export const wordKey = (routeId: string, leg: number) => `${routeId}/${leg}`;

const point = ([longitude, latitude]: MapPosition): [number, number] => [longitude, latitude];

const same = (a: MapPosition, b: MapPosition) => a[0] === b[0] && a[1] === b[1];

/**
 * The Routes with the one being looked at last, and the Places that can be
 * chosen beside it just under it: what is drawn last lies on top.
 */
function bottomFirst(routes: readonly MapRoute[]): readonly MapRoute[] {
  return [
    ...routes.filter((route) => route.emphasis === 'other'),
    ...routes.filter((route) => route.emphasis === 'choices'),
    ...routes.filter((route) => route.emphasis === 'chosen'),
  ];
}

/**
 * The point halfway along a line, by its length on the ground as a screen
 * near the city draws it: where the walking time of a leg is written.
 */
export function halfway(line: readonly MapPosition[]): MapPosition | null {
  const first = line[0];
  if (first === undefined) return null;
  // Across a city the degrees of longitude shrink by the cosine of the latitude, and no more.
  const across = Math.cos((first[1] * Math.PI) / 180);
  const pieces = line.slice(1).map((to, index) => {
    const from = line[index] ?? to;
    return Math.hypot((to[0] - from[0]) * across, to[1] - from[1]);
  });
  let left = pieces.reduce((sum, piece) => sum + piece, 0) / 2;
  for (const [index, piece] of pieces.entries()) {
    const from = line[index];
    const to = line[index + 1];
    if (from === undefined || to === undefined) break;
    if (left <= piece) {
      const share = piece === 0 ? 0 : left / piece;
      return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
    }
    left -= piece;
  }
  return line[line.length - 1] ?? first;
}

/** Twice the area a ring encloses, signed: positive when it turns counter-clockwise. */
function turning(ring: readonly MapPosition[]): number {
  let sum = 0;
  for (const [index, to] of ring.entries()) {
    const from = ring[index - 1] ?? ring[ring.length - 1] ?? to;
    sum += (to[0] - from[0]) * (to[1] + from[1]);
  }
  return -sum;
}

/** The world, as far north and south as the map draws it. */
const WORLD: [number, number][] = [
  [-180, -85],
  [180, -85],
  [180, 85],
  [-180, 85],
  [-180, -85],
];

/**
 * The features of a city's edge: the world with a hole for each polygon of
 * the city, which is dimmed, and the outline of each polygon. The holes turn
 * against the world, as GeoJSON has a hole turn (RFC 7946, 3.1.6).
 */
function areaFeatures(area: MapArea): RouteFeature[] {
  const outers = area.flatMap(([outer]) =>
    outer === undefined || outer.length < 4 ? [] : [outer],
  );
  if (outers.length === 0) return [];
  const holes = outers.map((ring) => {
    const points = ring.map(point);
    return turning(ring) > 0 ? points.reverse() : points;
  });
  return [
    {
      type: 'Feature',
      properties: { part: 'outside' },
      geometry: { type: 'Polygon', coordinates: [WORLD, ...holes] },
    },
    {
      type: 'Feature',
      properties: { part: 'edge' },
      geometry: { type: 'MultiLineString', coordinates: outers.map((ring) => ring.map(point)) },
    },
  ];
}

export function routeCollection({ routes = [], hidden, area }: Drawn): RouteCollection {
  const lines = bottomFirst(routes).flatMap((route) =>
    route.legLines
      // A line needs two points; a leg that has none is a leg nobody walks.
      .filter((line) => line.length >= 2)
      .map((line): RouteFeature => ({
        type: 'Feature',
        properties: { part: route.emphasis === 'chosen' ? 'ahead' : 'other', route: route.id },
        geometry: { type: 'LineString', coordinates: line.map(point) },
      })),
  );

  const labels = routes
    .filter((route) => route.emphasis === 'chosen')
    .flatMap((route) =>
      route.legLines.flatMap((line, index): RouteFeature[] => {
        const clock = route.legLabels?.[index] ?? null;
        const at = line.length >= 2 ? halfway(line) : null;
        return clock === null || at === null || hidden?.has(wordKey(route.id, index)) === true
          ? []
          : [
              {
                type: 'Feature',
                properties: { part: 'mark', route: route.id, clock },
                geometry: { type: 'Point', coordinates: point(at) },
              },
            ];
      }),
    );

  const edge = area == null ? [] : areaFeatures(area);
  return { type: 'FeatureCollection', features: [...edge, ...lines, ...labels] };
}

/**
 * How the approved style writes a walking time (`marks` layer of
 * design/system/map): 11 points high, centred on its point. A letter is taken
 * as wide as the widest of the face's figures, and a little of the halo
 * around the word is kept clear too.
 */
const WORD_SIZE = 11;
const WORD_LETTER = 0.62 * WORD_SIZE;
const WORD_HALO = 2;

/** Something drawn on the map that a walking time must not stand on: where, how far moved, how large. */
export interface Obstacle {
  readonly position: MapPosition;
  readonly offset?: readonly [x: number, y: number] | undefined;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/**
 * The walking times that would stand on a stop, a start, a finish, a name or
 * the person, or on another walking time, at `zoom` — each by `wordKey`. The
 * marks are what is looked at; a time that would cover one is left out until
 * the map comes close enough for it to stand clear, and the list of the
 * Route says every time. While the zoom is not known, none is left out.
 */
export function hiddenWords(
  routes: readonly MapRoute[] = [],
  zoom: number | null,
  obstacles: readonly Obstacle[],
): ReadonlySet<string> {
  if (zoom === null) return new Set();
  const words = routes
    .filter((route) => route.emphasis === 'chosen')
    .flatMap((route) =>
      route.legLines.flatMap((line, index) => {
        const clock = route.legLabels?.[index] ?? null;
        const at = line.length >= 2 ? halfway(line) : null;
        if (clock === null || at === null) return [];
        const box: Box = {
          ...onScreen(at, zoom),
          halfWidth: (clock.length * WORD_LETTER) / 2 + WORD_HALO,
          halfHeight: WORD_SIZE / 2 + WORD_HALO,
        };
        return [{ key: wordKey(route.id, index), box }];
      }),
    );
  const marks = obstacles.map((obstacle): Box => {
    const at = onScreen(obstacle.position, zoom);
    const [x, y] = obstacle.offset ?? [0, 0];
    return {
      x: at.x + x,
      y: at.y + y,
      halfWidth: obstacle.halfWidth,
      halfHeight: obstacle.halfHeight,
    };
  });
  const clear = clearWords(
    words.map((word) => word.box),
    marks,
  );
  return new Set(words.filter((_, index) => clear[index] !== true).map((word) => word.key));
}

/** Where a request or a Route starts and ends, as marks: `both` where it ends where it started. */
export interface TerminusMark {
  readonly end: 'start' | 'finish' | 'both';
  readonly position: MapPosition;
}

/** The start and the finish as marks; a round trip starts and ends at one point and has one mark there. */
export function terminusMarks(
  start: MapPosition | null | undefined,
  finish: MapPosition | null | undefined,
): readonly TerminusMark[] {
  if (start != null && finish != null && same(start, finish)) {
    return [{ end: 'both', position: start }];
  }
  return [
    ...(start == null ? [] : [{ end: 'start' as const, position: start }]),
    ...(finish == null ? [] : [{ end: 'finish' as const, position: finish }]),
  ];
}

/** A stop as a mark on the map: whose it is, and whether its Route is the one being looked at. */
export interface StopMark {
  readonly key: string;
  readonly routeId: string;
  readonly stop: MapStop;
  readonly faint: boolean;
}

/** Every stop of every Route shown, the stops of the Route being looked at last — on top. */
export function stopMarks(routes: readonly MapRoute[] = []): readonly StopMark[] {
  return bottomFirst(routes).flatMap((route) =>
    route.stops.map((stop) => ({
      key: `${route.id}/${stop.id}/${stop.order}`,
      routeId: route.id,
      stop,
      faint: route.emphasis === 'other',
    })),
  );
}

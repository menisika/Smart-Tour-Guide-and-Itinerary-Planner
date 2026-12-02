import type { MapPosition, MapRoute, MapStop } from './map-view.types';

/**
 * What the product draws over the base map, as the data of the style's
 * `route` source: the walking line of every leg of every Route shown
 * (`RTE-19`), and where the request or the Route starts and ends. Each
 * feature says which `part` it is, and the layers of the approved style pick
 * theirs by it (design/system/live-map.js is the reference).
 *
 * The stops are not here: they are marks of the design system standing on the
 * map (`marks.tsx`), which a person can press and a screen reader can name.
 */

/**
 * - `ahead` — a leg of the Route being looked at;
 * - `other` — a leg of an option offered beside it;
 * - `terminus` — the start or the finish.
 */
export type RoutePart = 'ahead' | 'other' | 'terminus';

export interface RouteFeature {
  type: 'Feature';
  properties: { part: RoutePart; route?: string };
  geometry:
    | { type: 'LineString'; coordinates: [number, number][] }
    | { type: 'Point'; coordinates: [number, number] };
}

/** A GeoJSON feature collection, written out so that both renderers take it as it is. */
export interface RouteCollection {
  type: 'FeatureCollection';
  features: RouteFeature[];
}

export interface Drawn {
  readonly routes?: readonly MapRoute[] | undefined;
  readonly start?: MapPosition | null | undefined;
  readonly finish?: MapPosition | null | undefined;
}

const point = ([longitude, latitude]: MapPosition): [number, number] => [longitude, latitude];

const same = (a: MapPosition, b: MapPosition) => a[0] === b[0] && a[1] === b[1];

/** The Routes with the one being looked at last: what is drawn last lies on top. */
function bottomFirst(routes: readonly MapRoute[]): readonly MapRoute[] {
  return [
    ...routes.filter((route) => route.emphasis === 'other'),
    ...routes.filter((route) => route.emphasis === 'chosen'),
  ];
}

export function routeCollection({ routes = [], start, finish }: Drawn): RouteCollection {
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

  // A round trip starts and ends at one point, and shows one mark there.
  const ends = [start, finish].filter(
    (end, index, all): end is MapPosition =>
      end != null && all.findIndex((other) => other != null && same(other, end)) === index,
  );
  const termini = ends.map((end): RouteFeature => ({
    type: 'Feature',
    properties: { part: 'terminus' },
    geometry: { type: 'Point', coordinates: point(end) },
  }));

  return { type: 'FeatureCollection', features: [...lines, ...termini] };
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

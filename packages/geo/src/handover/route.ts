import {
  locationOfSharedStop,
  type RoutePlace,
  type SharedRoute,
  type TravelMode,
} from '@promenade/contracts';

/**
 * What leaves the product when a Route is handed to another map application
 * (`EDT-9`; ADR-0032, points 1, 2 and 5): its stops in order, each with its
 * name in the person's language and its coordinates, the walking line of the
 * legs between them, its name and the address of its Route Page. Nothing
 * else — no Story, nothing about the person, and never a point taken from the
 * person's position nor the leg that touches it.
 */

/** A point handed over: a stop, or an end the person picked on the map. */
export interface HandoverPoint {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
}

/** A position of a walking line: `[longitude, latitude]`, as GeoJSON writes it. */
export type LinePosition = readonly [number, number];

export interface HandoverRoute {
  /** The name of the Route, as the person reads it. */
  readonly name: string;
  /** The address of its Route Page; `null` while the server does not hold the Route. */
  readonly pageAddress: string | null;
  readonly travelMode: TravelMode;
  /**
   * The points in order: the start where the person picked it on the map,
   * the stops — a Place at its location, a Break at its Venue, a Break with
   * no Venue left out — and the finish where the person picked it.
   */
  readonly points: readonly HandoverPoint[];
  /**
   * Whether the Route begins at the person's position. The position is never
   * handed over; a link that may leave its start out does, and the other
   * application starts from where the person is (ADR-0032, point 2).
   */
  readonly fromPosition: boolean;
  /** The walking line of every leg handed over, in order (`RTE-19`). */
  readonly line: readonly (readonly LinePosition[])[];
}

/** How the points of a handed-over Route are named, in the person's language. */
export interface HandoverWords {
  readonly start: string;
  readonly finish: string;
  /** The name of a Place: in the person's language, else its local name (`I18N-2`). */
  readonly place: (place: RoutePlace) => string;
}

/**
 * The Route a page shows (`sharedRouteOf` of `contracts`), handed over. The
 * application and the Route Page both hand a Route over from it, so that they
 * give the same stops in the same order.
 */
export function handoverOf(
  shared: SharedRoute,
  name: string,
  pageAddress: string | null,
  words: HandoverWords,
): HandoverRoute {
  const points: HandoverPoint[] = [];
  /** The point each end of a leg stands at: the start, each stop, the finish; `null` where none is handed over. */
  const ends: (HandoverPoint | null)[] = [];

  const start =
    shared.start === null
      ? null
      : { name: words.start, latitude: shared.start.latitude, longitude: shared.start.longitude };
  ends.push(start);
  if (start !== null) points.push(start);

  for (const stop of shared.stops) {
    const location = locationOfSharedStop(shared, stop);
    const placeId =
      stop.type === 'place'
        ? stop.placeId
        : shared.breaks.find((item) => item.breakId === stop.breakId)?.placeId;
    const place = shared.places.find((one) => one.placeId === placeId);
    if (location === null || place === undefined) {
      ends.push(null);
      continue;
    }
    const point = { name: words.place(place), ...location };
    ends.push(point);
    points.push(point);
  }

  const finish =
    shared.finish === null
      ? null
      : {
          name: words.finish,
          latitude: shared.finish.latitude,
          longitude: shared.finish.longitude,
        };
  ends.push(finish);
  if (finish !== null) points.push(finish);

  const line: LinePosition[][] = [];
  shared.legs.forEach((leg, index) => {
    if (leg === null) return;
    const drawn = shared.legLines[index];
    if (drawn !== null && drawn !== undefined) {
      line.push(drawn.map(([longitude, latitude]) => [longitude, latitude] as const));
      return;
    }
    // A leg an edit made without the network has no line yet: straight between its two ends.
    const from = ends[index];
    const to = ends[index + 1];
    if (from === null || from === undefined || to === null || to === undefined) return;
    line.push([
      [from.longitude, from.latitude],
      [to.longitude, to.latitude],
    ]);
  });

  return {
    name,
    pageAddress,
    travelMode: shared.travelMode,
    points,
    fromPosition: shared.start === null,
    line,
  };
}

/**
 * A coordinate in degrees as a link and a file write it: at most seven
 * decimal places, about a centimetre, with no trailing zero.
 */
export function degreesText(degrees: number): string {
  return String(Number(degrees.toFixed(7)));
}

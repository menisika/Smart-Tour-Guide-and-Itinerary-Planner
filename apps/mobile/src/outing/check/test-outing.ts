import {
  loopPoints,
  loopWalk,
  planPlace,
  type Point,
  type RecordedTrack,
  syntheticTrack,
  type TestLoop,
  type TriggerPlace,
} from '@promenade/triggers';

import type { MapBounds, MapPosition, MapRoute, MapStopState } from '../../map';

/**
 * The test Outing of the device check: a handful of synthetic Places round a
 * point, laid on the phone — round where the person starts, or round a point
 * picked on the map — so that the owner can walk it wherever they are, with no
 * computer at hand. No city is named: the area is a parameter (`TestLoop`) and
 * a point.
 */
export interface TestOuting {
  readonly anchor: Point;
  readonly loop: TestLoop;
  readonly places: readonly TriggerPlace[];
}

/** The loop the check starts with: six Places on a circle of 250 m, about half an hour on foot. */
export const DEFAULT_TEST_LOOP: TestLoop = { count: 6, radiusMeters: 250 };

/** The visit planned at each test Place, in seconds: the Visit rule then asks a minute's stay. */
export const TEST_PLACE_VISIT_SECONDS = 300;

/** How long the recorded walk stands at each Place, in seconds: past a minute, for the Visit rule. */
export const RECORDED_STAND_SECONDS = 75;

/** The identifier of the test Place with this number, from 1. */
export const testPlaceId = (number: number) => `test-${number}`;

/** The number of a test Place, from its identifier; 0 for anything else. */
export function testPlaceNumber(placeId: string): number {
  const match = /^test-(\d+)$/.exec(placeId);
  return match === null ? 0 : Number(match[1]);
}

/** Lays the test Outing round a point. */
export function layTestOuting(anchor: Point, loop: TestLoop): TestOuting {
  return {
    anchor,
    loop,
    places: loopPoints(loop).map((at, index) =>
      planPlace(testPlaceId(index + 1), at, {
        origin: anchor,
        plannedVisitSeconds: TEST_PLACE_VISIT_SECONDS,
      }),
    ),
  };
}

/**
 * The walk of the test Outing as a recorded track — out from the point, a
 * stand at each Place, and back — for the simulated source: synthetic, with a
 * little scatter, the same every time.
 */
export function recordedWalkOf(outing: TestOuting): RecordedTrack {
  return syntheticTrack(
    {
      description: 'The walk of the test Outing of the device check.',
      origin: outing.anchor,
      noiseMeters: 3,
      seed: 1,
    },
    loopWalk(outing.loop, { standSeconds: RECORDED_STAND_SECONDS }),
  );
}

const positionOf = (point: Point): MapPosition => [point.longitude, point.latitude];

/** How each Place stands, for its mark on the map. */
export interface PlaceMarks {
  readonly present: readonly string[];
  readonly visited: readonly string[];
  readonly passed: readonly string[];
}

/**
 * The test Outing as a Route on the map: from the point to each Place in turn
 * and back, in straight legs — the check has no street network on the phone,
 * as an Outing has none until S4.
 */
export function mapRouteOf(
  outing: TestOuting,
  marks: PlaceMarks,
  label: (number: number) => string,
): MapRoute {
  const points = [outing.anchor, ...outing.places, outing.anchor];
  const stateOf = (placeId: string): MapStopState =>
    marks.present.includes(placeId)
      ? 'current'
      : marks.visited.includes(placeId)
        ? 'done'
        : marks.passed.includes(placeId)
          ? 'skipped'
          : 'next';

  return {
    id: 'test-outing',
    emphasis: 'chosen',
    legLines: points.slice(1).map((point, index) => {
      const from = points[index] ?? point;
      return [positionOf(from), positionOf(point)];
    }),
    stops: outing.places.map((place, index) => ({
      id: place.placeId,
      order: index + 1,
      position: positionOf(place),
      kind: 'place' as const,
      state: stateOf(place.placeId),
      label: label(index + 1),
    })),
  };
}

/** What the map frames: the point and every Place, with a margin of a fifth on each side. */
export function boundsOf(outing: TestOuting): MapBounds {
  const points = [outing.anchor, ...outing.places];
  const west = Math.min(...points.map((point) => point.longitude));
  const east = Math.max(...points.map((point) => point.longitude));
  const south = Math.min(...points.map((point) => point.latitude));
  const north = Math.max(...points.map((point) => point.latitude));
  const marginX = (east - west) / 5;
  const marginY = (north - south) / 5;
  return [west - marginX, south - marginY, east + marginX, north + marginY];
}

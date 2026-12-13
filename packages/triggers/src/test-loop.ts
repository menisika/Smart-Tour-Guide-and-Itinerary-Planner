import type { PlanPoint, TrackSegment } from './synthetic-track.ts';

/**
 * A test area that can be laid anywhere: Places evenly round a circle on a
 * flat plan, the Route going round it clockwise from north. The plan is in
 * metres from its middle, so it belongs to no city: a check lays it round
 * whatever point it is given — where the person starts, or a point picked on
 * the map — and a recorded walk of it is drawn on the same plan.
 */
export interface TestLoop {
  /** How many Places stand on the circle. */
  readonly count: number;
  /** How far each stands from the middle, in metres. */
  readonly radiusMeters: number;
}

/** The fewest and the most Places a loop holds. */
export const TEST_LOOP_COUNT = { min: 2, max: 8 } as const;
/**
 * The smallest and the largest circle, in metres. At the smallest, the most
 * Places still stand further apart than two of the largest resting radii, so
 * that each is a scene of its own.
 */
export const TEST_LOOP_RADIUS = { min: 100, max: 600 } as const;

/** The points of the Places of a loop, in the order of its Route. */
export function loopPoints(loop: TestLoop): PlanPoint[] {
  const points: PlanPoint[] = [];
  for (let index = 0; index < loop.count; index += 1) {
    const angle = (2 * Math.PI * index) / loop.count;
    points.push({
      east: Math.round(loop.radiusMeters * Math.sin(angle)),
      north: Math.round(loop.radiusMeters * Math.cos(angle)),
    });
  }
  return points;
}

/**
 * The walk of a loop from its middle: out to the first Place, a stand at each
 * Place in the order of the Route, and back to the middle.
 */
export function loopWalk(
  loop: TestLoop,
  options: { readonly standSeconds: number; readonly speed?: number },
): TrackSegment[] {
  const segments: TrackSegment[] = [];
  const speed = options.speed === undefined ? {} : { speed: options.speed };
  for (const point of loopPoints(loop)) {
    segments.push({ kind: 'walk', to: point, ...speed });
    segments.push({ kind: 'stand', seconds: options.standSeconds });
  }
  segments.push({ kind: 'walk', to: { east: 0, north: 0 }, ...speed });
  return segments;
}

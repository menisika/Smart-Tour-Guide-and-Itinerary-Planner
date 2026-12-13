import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { type PlanePoint, spreadApart } from './spread.ts';

const APART = 60;
const distance = (a: PlanePoint, b: PlanePoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** The least distance between two of the points. */
function closest(points: readonly PlanePoint[]): number {
  let least = Infinity;
  for (const [i, one] of points.entries()) {
    for (const other of points.slice(i + 1)) least = Math.min(least, distance(one, other));
  }
  return least;
}

describe('marks moved apart', () => {
  it('leaves points with room between them where they are', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
    ];
    expect(spreadApart(points, APART)).toEqual(points);
  });

  it('moves two close points apart along the line between them, each by half', () => {
    const [one, other] = spreadApart(
      [
        { x: 100, y: 100 },
        { x: 100, y: 120 },
      ],
      APART,
    );
    expect(one?.x).toBeCloseTo(100, 6);
    expect(other?.x).toBeCloseTo(100, 6);
    expect(one?.y).toBeCloseTo(80, 6);
    expect(other?.y).toBeCloseTo(140, 6);
  });

  it('moves points that stand at one point apart, the same way every time', () => {
    const at = Array.from({ length: 4 }, () => ({ x: 300, y: 300 }));
    const spread = spreadApart(at, APART);
    expect(closest(spread)).toBeGreaterThanOrEqual(APART - 0.001);
    expect(spreadApart(at, APART)).toEqual(spread);
  });

  it('keeps a fixed point where it is, and the other takes the whole move', () => {
    const [end, stop] = spreadApart(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      APART,
      { fixed: [true, false] },
    );
    expect(end).toEqual({ x: 0, y: 0 });
    expect(stop?.x).toBeCloseTo(APART, 6);
  });

  it('keeps every point inside the box it is given, and still apart', () => {
    const within = { left: 30, top: 30, right: 1170, bottom: 600 };
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.integer({ min: 30, max: 1170 }),
            y: fc.integer({ min: 30, max: 600 }),
          }),
          { minLength: 2, maxLength: 12 },
        ),
        (points) => {
          const spread = spreadApart(points, APART, { within });
          for (const point of spread) {
            expect(point.x).toBeGreaterThanOrEqual(within.left);
            expect(point.x).toBeLessThanOrEqual(within.right);
            expect(point.y).toBeGreaterThanOrEqual(within.top);
            expect(point.y).toBeLessThanOrEqual(within.bottom);
          }
          expect(closest(spread)).toBeGreaterThanOrEqual(APART - 0.5);
        },
      ),
      { numRuns: 300 },
    );
  });
});

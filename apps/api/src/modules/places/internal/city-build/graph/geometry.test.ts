import type { Boundary } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { cutAreaOf, distanceMeters } from './geometry.ts';

/** One degree along a meridian, by the mean radius of the Earth. */
const METERS_PER_DEGREE = 111_195.08;

describe('the distance between two points', () => {
  it('is the arc between them', () => {
    expect(
      distanceMeters({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 }),
    ).toBeCloseTo(METERS_PER_DEGREE, 1);
    expect(
      distanceMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }),
    ).toBeCloseTo(METERS_PER_DEGREE, 1);
    // A degree of longitude is half as long at sixty degrees of latitude.
    expect(
      distanceMeters({ latitude: 60, longitude: 10 }, { latitude: 60, longitude: 11 }),
    ).toBeCloseTo(METERS_PER_DEGREE / 2, -1);
  });

  it('is the same both ways and nothing from a point to itself', () => {
    const a = { latitude: 12.3456, longitude: -45.6789 };
    const b = { latitude: 12.3501, longitude: -45.6712 };

    expect(distanceMeters(a, b)).toBe(distanceMeters(b, a));
    expect(distanceMeters(a, a)).toBe(0);
  });
});

/** A square of a hundredth of a degree — about 1.1 km — with a square hole in its middle. */
const squareWithHole: Boundary = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [10, 0],
        [10.01, 0],
        [10.01, 0.01],
        [10, 0.01],
        [10, 0],
      ],
      [
        [10.004, 0.004],
        [10.006, 0.004],
        [10.006, 0.006],
        [10.004, 0.006],
        [10.004, 0.004],
      ],
    ],
    // An exclave to the east, about 1.1 km away.
    [
      [
        [10.02, 0],
        [10.021, 0],
        [10.021, 0.001],
        [10.02, 0.001],
        [10.02, 0],
      ],
    ],
  ],
};

/** A point so many metres east and north of the south-west corner of the square. */
function at(eastMeters: number, northMeters: number) {
  return {
    latitude: northMeters / METERS_PER_DEGREE,
    longitude: 10 + eastMeters / METERS_PER_DEGREE,
  };
}

describe('the area a graph is cut to', () => {
  it('holds what is inside the boundary, whatever the margin', () => {
    const area = cutAreaOf(squareWithHole, 0);

    expect(area.holds(at(100, 100))).toBe(true);
    expect(area.holds(at(1000, 1000))).toBe(true);
    // The exclave.
    expect(area.holds(at(2280, 50))).toBe(true);
  });

  it('holds a point outside the boundary up to the margin and no farther', () => {
    const area = cutAreaOf(squareWithHole, 200);

    expect(area.holds(at(-199, 500))).toBe(true);
    expect(area.holds(at(-201, 500))).toBe(false);
    expect(area.holds(at(500, -199))).toBe(true);
    expect(area.holds(at(500, -201))).toBe(false);
    // Beyond a corner the margin is a quarter of a circle, not a square.
    expect(area.holds(at(-140, -140))).toBe(true);
    expect(area.holds(at(-145, -145))).toBe(false);
  });

  it('holds nothing outside the boundary with no margin', () => {
    const area = cutAreaOf(squareWithHole, 0);

    expect(area.holds(at(-1, 500))).toBe(false);
    expect(area.holds(at(1500, 500))).toBe(false);
  });

  it('counts a hole as outside', () => {
    // The hole is about 222 m wide; its middle is 111 m from its sides.
    expect(cutAreaOf(squareWithHole, 0).holds(at(556, 556))).toBe(false);
    expect(cutAreaOf(squareWithHole, 100).holds(at(556, 556))).toBe(false);
    expect(cutAreaOf(squareWithHole, 120).holds(at(556, 556))).toBe(true);
  });

  it('joins the parts of a boundary once the margin reaches across', () => {
    // Half-way between the square and its exclave: about 556 m from each.
    const between = at(1668, 50);

    expect(cutAreaOf(squareWithHole, 500).holds(between)).toBe(false);
    expect(cutAreaOf(squareWithHole, 600).holds(between)).toBe(true);
  });

  it('refuses a margin that is no distance', () => {
    expect(() => cutAreaOf(squareWithHole, -1)).toThrow(RangeError);
    expect(() => cutAreaOf(squareWithHole, Number.NaN)).toThrow(RangeError);
  });
});

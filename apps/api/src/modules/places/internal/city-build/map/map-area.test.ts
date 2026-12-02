import type { Boundary } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { distanceMeters } from '../graph/geometry.ts';
import { bboxArgument, mapAreaOf } from './map-area.ts';

/** A boundary of one square, from its south-west corner. */
function square(west: number, south: number, side: number): Boundary {
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [west + side, south],
          [west + side, south + side],
          [west, south + side],
          [west, south],
        ],
      ],
    ],
  };
}

describe('the area a map is cut to', () => {
  it('is the box around the boundary when the margin is nothing', () => {
    expect(mapAreaOf(square(10, 20, 0.5), 0)).toEqual({
      west: 10,
      south: 20,
      east: 10.5,
      north: 20.5,
    });
  });

  it('holds every polygon of a boundary of several parts, and what lies between them', () => {
    const [first] = square(10, 20, 0.1).coordinates;
    const [second] = square(10.4, 19.7, 0.1).coordinates;
    if (first === undefined || second === undefined) throw new Error('A square has a polygon.');

    expect(mapAreaOf({ type: 'MultiPolygon', coordinates: [first, second] }, 0)).toEqual({
      west: 10,
      south: 19.7,
      east: 10.5,
      north: 20.1,
    });
  });

  it.each([0, 31, 60, -72])(
    'is wider than the boundary by the margin on every side, at latitude %d',
    (latitude) => {
      const margin = 750;
      const side = 0.05;
      const area = mapAreaOf(square(15, latitude, side), margin);
      const middle = { latitude: latitude + side / 2, longitude: 15 + side / 2 };

      // East and west are measured along the side nearer the pole, where a degree is shortest.
      const nearPole = Math.abs(latitude) > Math.abs(latitude + side) ? latitude : latitude + side;
      const beyond = {
        north: distanceMeters(
          { ...middle, latitude: latitude + side },
          { ...middle, latitude: area.north },
        ),
        south: distanceMeters({ ...middle, latitude }, { ...middle, latitude: area.south }),
        east: distanceMeters(
          { latitude: nearPole, longitude: 15 + side },
          { latitude: nearPole, longitude: area.east },
        ),
        west: distanceMeters(
          { latitude: nearPole, longitude: 15 },
          { latitude: nearPole, longitude: area.west },
        ),
      };

      for (const distance of Object.values(beyond)) {
        expect(distance).toBeGreaterThanOrEqual(margin);
        // And not by much more: the margin is kept, not multiplied.
        expect(distance).toBeLessThan(margin * 1.01);
      }
    },
  );

  it('is rounded outward to seven decimal places, so that it never loses a part of the city', () => {
    const boundary = square(2.000_000_04, 1.000_000_04, 0.012_345_678_9);
    const area = mapAreaOf(boundary, 0);

    expect(area).toEqual({ west: 2, south: 1, east: 2.012_345_8, north: 1.012_345_8 });
  });

  it('gives the same box for the same city, whatever the order of its parts', () => {
    const [first] = square(10, 20, 0.1).coordinates;
    const [second] = square(10.4, 19.7, 0.1).coordinates;
    if (first === undefined || second === undefined) throw new Error('A square has a polygon.');

    expect(mapAreaOf({ type: 'MultiPolygon', coordinates: [second, first] }, 300)).toEqual(
      mapAreaOf({ type: 'MultiPolygon', coordinates: [first, second] }, 300),
    );
  });

  it('ends where the square map of the world ends', () => {
    const area = mapAreaOf(square(179.9, 84.99, 0.05), 100_000);

    expect(area.north).toBeLessThanOrEqual(85.051_128_8);
    expect(area.east).toBe(180);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('refuses a margin of %d', (margin) => {
    expect(() => mapAreaOf(square(10, 20, 0.5), margin)).toThrow(RangeError);
  });

  it('is written for the tool as west, south, east, north with seven decimal places', () => {
    expect(bboxArgument({ west: -0.5, south: 1, east: 2.012_345_8, north: 85 })).toBe(
      '-0.5000000,1.0000000,2.0123458,85.0000000',
    );
  });
});

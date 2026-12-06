import type { Boundary, CityListing } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import type { MapPosition } from '../../map';
import {
  boundaryHolds,
  boundsOfBoundary,
  boundsOfPositions,
  cityAt,
  cityNearest,
  distanceMeters,
  lineLengthMeters,
  withMargin,
} from './geometry';

const square = (west: number, south: number, east: number, north: number): MapPosition[] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];

/** A town with a pond in its middle and an exclave to the east. */
const boundary: Boundary = {
  type: 'MultiPolygon',
  coordinates: [
    [
      square(2, 1, 2.01, 1.01) as [number, number][],
      square(2.004, 1.004, 2.006, 1.006) as [number, number][],
    ],
    [square(2.02, 1, 2.03, 1.01) as [number, number][]],
  ],
};

const city = (cityId: string, shape: Boundary, versionId: string | null): CityListing => ({
  cityId,
  names: [],
  regionId: 'a-region',
  timeZone: 'UTC',
  languages: ['en'],
  boundary: shape,
  versionId,
  areas: [],
});

describe('distances on the ground', () => {
  it('measures a degree of latitude as 111 km and a line as the sum of its parts', () => {
    expect(distanceMeters([0, 0], [0, 1])).toBeCloseTo(111_195, -2);
    expect(distanceMeters([10, 20], [10, 20])).toBe(0);
    expect(
      lineLengthMeters([
        [0, 0],
        [0, 0.001],
        [0, 0.002],
      ]),
    ).toBeCloseTo(distanceMeters([0, 0], [0, 0.002]), 6);
    expect(lineLengthMeters([[0, 0]])).toBe(0);
  });
});

describe('what a boundary spans and holds', () => {
  it('spans every polygon of the boundary', () => {
    expect(boundsOfBoundary(boundary)).toEqual([2, 1, 2.03, 1.01]);
    expect(boundsOfPositions([])).toBeNull();
  });

  it('holds a point in a polygon, and not one in a hole or between two polygons', () => {
    expect(boundaryHolds(boundary, [2.002, 1.002])).toBe(true);
    expect(boundaryHolds(boundary, [2.025, 1.005])).toBe(true);
    expect(boundaryHolds(boundary, [2.005, 1.005])).toBe(false);
    expect(boundaryHolds(boundary, [2.015, 1.005])).toBe(false);
    expect(boundaryHolds(boundary, [3, 3])).toBe(false);
  });

  it('gives a single position a few hundred metres to be shown in', () => {
    const [west, south, east, north] = withMargin([2, 1, 2, 1], 1);

    expect(east - west).toBeGreaterThan(0.001);
    expect(north - south).toBeGreaterThan(0.001);
    expect(withMargin([-180, -90, 180, 90], 0.5)).toEqual([-180, -90, 180, 90]);
  });
});

describe('the city a point is in', () => {
  const cities = [
    city('not-ready', boundary, null),
    city('ready', boundary, 'version-1'),
    city(
      'elsewhere',
      { type: 'MultiPolygon', coordinates: [[square(5, 5, 6, 6) as [number, number][]]] },
      'version-1',
    ),
  ];

  it('is a city with a published version whose boundary holds the point', () => {
    expect(cityAt(cities, [2.002, 1.002])?.cityId).toBe('ready');
    expect(cityAt(cities, [5.5, 5.5])?.cityId).toBe('elsewhere');
  });

  it('is none outside every city, and none where the only city has no data yet', () => {
    expect(cityAt(cities, [9, 9])).toBeNull();
    expect(cityAt([city('not-ready', boundary, null)], [2.002, 1.002])).toBeNull();
  });

  it('is, for a point outside every city, the published one nearest to it', () => {
    expect(cityNearest(cities, [2.002, 1.002])?.cityId).toBe('ready');
    expect(cityNearest(cities, [9, 9])?.cityId).toBe('elsewhere');
    expect(cityNearest(cities, [2.5, 1.5])?.cityId).toBe('ready');
    expect(cityNearest([city('not-ready', boundary, null)], [2.5, 1.5])).toBeNull();
  });
});

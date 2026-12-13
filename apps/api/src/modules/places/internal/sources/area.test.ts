import type { Boundary } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { boxMeetsBoundary, boxOf, containsPoint, quartersOf, tilesOf } from './area.ts';

/** A square ring from (west, south), `side` degrees wide, closed. */
function ring(west: number, south: number, side: number): [number, number][] {
  return [
    [west, south],
    [west + side, south],
    [west + side, south + side],
    [west, south + side],
    [west, south],
  ];
}

/** A square of four degrees with a hole of one degree in its middle. */
const holed: Boundary = {
  type: 'MultiPolygon',
  coordinates: [[ring(10, 20, 4), ring(11.5, 21.5, 1)]],
};

describe('the boundary of an area as the connectors read it', () => {
  it('has the box of every ring', () => {
    expect(boxOf(holed)).toEqual({ west: 10, south: 20, east: 14, north: 24 });
  });

  it('holds a point inside its outer ring and outside its holes', () => {
    expect(containsPoint(holed, { longitude: 10.5, latitude: 20.5 })).toBe(true);
    expect(containsPoint(holed, { longitude: 12, latitude: 22 })).toBe(false);
    expect(containsPoint(holed, { longitude: 15, latitude: 22 })).toBe(false);
  });

  it('meets a box that holds a corner of it, lies within it, or crosses an edge of it', () => {
    expect(boxMeetsBoundary({ west: 13, south: 23, east: 15, north: 25 }, holed)).toBe(true);
    expect(boxMeetsBoundary({ west: 10.2, south: 20.2, east: 10.4, north: 20.4 }, holed)).toBe(
      true,
    );
    // A thin box across the middle: no corner of either lies in the other, the edges cross.
    expect(boxMeetsBoundary({ west: 9, south: 20.1, east: 15, north: 20.2 }, holed)).toBe(true);
    expect(boxMeetsBoundary({ west: 15, south: 20, east: 16, north: 21 }, holed)).toBe(false);
  });

  it('is cut into the tiles of a grid laid from the meridian and the equator, those that meet it', () => {
    const narrow: Boundary = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [10.5, 20.5],
            [12.6, 20.5],
            [10.5, 22.6],
            [10.5, 20.5],
          ],
        ],
      ],
    };
    const tiles = tilesOf(narrow, 1).map(({ west, south }) => `${String(west)},${String(south)}`);
    // The triangle leaves out the one tile of its box beyond its long side.
    expect(tiles).toEqual(['10,20', '11,20', '12,20', '10,21', '11,21', '12,21', '10,22', '11,22']);
    expect(() => tilesOf(narrow, 0)).toThrow(RangeError);
  });

  it('cuts a box into its four quarters', () => {
    expect(quartersOf({ west: 0, south: 0, east: 2, north: 2 })).toEqual([
      { west: 0, south: 0, east: 1, north: 1 },
      { west: 1, south: 0, east: 2, north: 1 },
      { west: 0, south: 1, east: 1, north: 2 },
      { west: 1, south: 1, east: 2, north: 2 },
    ]);
  });
});

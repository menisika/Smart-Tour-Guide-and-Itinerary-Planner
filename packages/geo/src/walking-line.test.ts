import { walkingLineSchema } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { degreesE7, type NodeCoordinates } from './node-coordinates.ts';
import { walkingLineOf } from './walking-line.ts';

const coordinates: NodeCoordinates = {
  nodeCount: 4,
  latitudeE7: Int32Array.of(10_000_000, 10_001_000, 10_002_500, degreesE7(-1.0000001)),
  longitudeE7: Int32Array.of(20_000_000, 20_003_000, 20_003_000, degreesE7(-2.1234567)),
};

describe('the walking line of a path', () => {
  it('is one position per node, in the order walked, the longitude first', () => {
    expect(walkingLineOf(coordinates, [2, 1, 0])).toEqual([
      [2.0003, 1.00025],
      [2.0003, 1.0001],
      [2, 1],
    ]);
  });

  it('is the one position twice for a path that goes nowhere', () => {
    expect(walkingLineOf(coordinates, [1])).toEqual([
      [2.0003, 1.0001],
      [2.0003, 1.0001],
    ]);
  });

  it('gives the same numbers on every run: a whole number over ten million', () => {
    const first = JSON.stringify(walkingLineOf(coordinates, [0, 3, 2]));

    for (let run = 0; run < 10; run += 1) {
      expect(JSON.stringify(walkingLineOf(coordinates, [0, 3, 2]))).toBe(first);
    }
    expect(walkingLineOf(coordinates, [3, 0])[0]).toEqual([-2.1234567, -1.0000001]);
  });

  it('is a line the wire answer accepts', () => {
    expect(walkingLineSchema.safeParse(walkingLineOf(coordinates, [0, 1, 2])).success).toBe(true);
    expect(walkingLineSchema.safeParse(walkingLineOf(coordinates, [0])).success).toBe(true);
  });

  it('refuses a path with no node, and a node the coordinates do not place', () => {
    expect(() => walkingLineOf(coordinates, [])).toThrow(RangeError);
    expect(() => walkingLineOf(coordinates, [0, 4])).toThrow(RangeError);
  });
});

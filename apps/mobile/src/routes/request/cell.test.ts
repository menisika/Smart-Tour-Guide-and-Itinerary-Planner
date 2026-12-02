import {
  MAX_CELL_SIZE_METERS,
  MIN_CELL_SIZE_METERS,
  routeEndpointSchema,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import type { MapPosition } from '../../map';
import { CELL_SIZE_METERS, coarsenToCell } from './cell';
import { distanceMeters } from './geometry';
import { positions } from './testing/generated';

/** The seed of the generated positions; a failure names the position itself. */
const SEED = 20261202;
const CASES = 20_000;

const centreOf = (position: MapPosition): MapPosition => {
  const cell = coarsenToCell(position);
  return [cell.centerLongitude, cell.centerLatitude];
};

/** A position moved by metres to the north and to the east, kept on the globe. */
function moved(position: MapPosition, northMeters: number, eastMeters: number): MapPosition {
  const metersPerDegree = 111_195;
  const latitude = position[1] + northMeters / metersPerDegree;
  const longitude =
    position[0] + eastMeters / (metersPerDegree * Math.cos((position[1] * Math.PI) / 180));
  return [Math.min(180, Math.max(-180, longitude)), Math.min(90, Math.max(-90, latitude))];
}

describe('a position is coarsened to a cell before it may leave the device (invariant 8 of §3.6)', () => {
  const generated = positions(SEED, CASES);

  it('the size of the cell is a constant between the bounds of the contract', () => {
    expect(Number.isInteger(CELL_SIZE_METERS)).toBe(true);
    expect(CELL_SIZE_METERS).toBeGreaterThanOrEqual(MIN_CELL_SIZE_METERS);
    expect(CELL_SIZE_METERS).toBeLessThanOrEqual(MAX_CELL_SIZE_METERS);
  });

  it('whatever the position, what is sent is a cell of the contract and nothing more', () => {
    for (const position of generated) {
      const cell = coarsenToCell(position);

      expect(routeEndpointSchema.safeParse(cell).success, String(position)).toBe(true);
      expect(Object.keys(cell).sort(), String(position)).toEqual([
        'centerLatitude',
        'centerLongitude',
        'kind',
        'sizeMeters',
      ]);
      expect(cell.kind).toBe('cell');
      expect(cell.sizeMeters).toBe(CELL_SIZE_METERS);
    }
  });

  it('what is sent is the centre of a cell: coarsening it again changes nothing', () => {
    for (const position of generated) {
      const centre = centreOf(position);

      expect(centreOf(centre), String(position)).toEqual(centre);
    }
  });

  it('the centre is in the cell of the position: never further than the half-diagonal of the largest cell', () => {
    // A cell of 150 m has a half-diagonal of 106 m; at a pole a cell is a
    // sector of a disc, whose farthest corner is 108 m from its centre.
    const farthest = 110;
    for (const position of generated) {
      expect(distanceMeters(position, centreOf(position)), String(position)).toBeLessThan(farthest);
    }
  });

  it('every position of a cell sends the same: 49 m from the centre in any direction is still the cell', () => {
    // A cell is at least 100 m across, so nothing finer than that is told.
    const within = MIN_CELL_SIZE_METERS / 2 - 1;
    const steps: readonly (readonly [number, number])[] = [
      [within, 0],
      [-within, 0],
      [0, within],
      [0, -within],
    ];
    for (const position of generated) {
      const centre = centreOf(position);
      // At the very pole "east" has no meaning; the row next to it is checked like every other.
      if (Math.abs(centre[1]) > 89.999) continue;
      for (const [north, east] of steps) {
        expect(
          centreOf(moved(centre, north, east)),
          `${String(position)} moved ${north}, ${east}`,
        ).toEqual(centre);
      }
    }
  });

  it('what is sent says nothing of where in the cell the person is', () => {
    // Positions scattered through one cell — around a centre, by less than
    // half the least size — all give the one answer.
    const next = positions(SEED + 1, 200);
    for (const position of next) {
      const centre = centreOf(position);
      if (Math.abs(centre[1]) > 89.999) continue;
      const answers = new Set<string>();
      for (let index = 0; index < 25; index += 1) {
        const north = ((index % 5) - 2) * 20;
        const east = (Math.floor(index / 5) - 2) * 20;
        answers.add(JSON.stringify(coarsenToCell(moved(centre, north, east))));
      }
      expect(answers.size, String(position)).toBe(1);
    }
  });

  it('two positions a cell and a half apart are in different cells', () => {
    for (const position of positions(SEED + 2, 2_000)) {
      if (Math.abs(position[1]) > 89.9) continue;
      const far = moved(position, CELL_SIZE_METERS * 1.5, 0);
      if (far[1] >= 90) continue;

      expect(centreOf(far), String(position)).not.toEqual(centreOf(position));
    }
  });
});

import { computeSparseMatrix } from '@promenade/routing';
import { describe, expect, it } from 'vitest';

import { loadCity } from './loaded-cities.ts';
import { PlaceReach } from './place-reach.ts';
import { publishedTown } from './testing/town.ts';

const town = publishedTown();
const { graph, matrix, places } = loadCity(town, 'foot');

function reachOf(
  reach: PlaceReach,
  ...question: Parameters<PlaceReach['between']>
): Record<string, [number | null, number | null]> {
  const { fromStart, toFinish } = reach.between(...question);
  return Object.fromEntries(
    places.map((place, index) => [
      place.placeId,
      [fromStart[index] ?? null, toFinish[index] ?? null],
    ]),
  );
}

describe('which Places a Route between two nodes could hold', () => {
  it('gives the least time from the start to each Place and from each Place to the finish', () => {
    const reach = reachOf(new PlaceReach(graph, matrix), 0, 8, false, 10_000);

    expect(reach['fountain']).toEqual([100, 7 * 80 - 120 + 20]);
    // By the short cut of 40 s in place of two stretches.
    expect(reach['cafe']).toEqual([2 * 80 + 40 + 80 + 20, 3 * 80 + 20]);
    expect(reach['far-tower']).toEqual([8 * 80 - 120 + 20, 20]);
  });

  it('answers nothing for a Place off the streets', () => {
    expect(reachOf(new PlaceReach(graph, matrix), 0, 8, false, 10_000)['apart']).toEqual([
      null,
      null,
    ]);
  });

  it('goes round the stairs when they are ruled out', () => {
    const reach = reachOf(new PlaceReach(graph, matrix), 0, 8, true, 10_000);

    expect(reach['cafe']).toEqual([5 * 80 + 20, 3 * 80 + 20]);
    expect(reach['fountain']).toEqual([100, 7 * 80 + 20]);
  });

  it('looks no farther than the limit', () => {
    const reach = reachOf(new PlaceReach(graph, matrix), 0, 0, false, 299);

    expect(reach['fountain']).toEqual([100, 100]);
    expect(reach['gallery']).toEqual([260, 260]);
    // The cafe is 300 s away.
    expect(reach['cafe']).toEqual([null, null]);
  });

  it('reaches a Place beyond the walking cut-off of the start through a Place between', () => {
    // A cut-off of 280 s: the cafe, 300 s from the start, is not walked to in one go, and
    // the matrix joins only Places within 280 s of each other.
    const near = computeSparseMatrix(graph, matrix.placeNode, 280);
    const reach = reachOf(new PlaceReach(graph, near), 0, 0, false, 10_000);

    expect(reach['gallery']).toEqual([260, 260]);
    // To the cafe through the fountain: 100 s, then 240 s from door to door.
    expect(reach['cafe']).toEqual([100 + 240, 240 + 100]);
    // And on to the oak, 200 s from the cafe.
    expect(reach['oak']).toEqual([100 + 240 + 200, 200 + 240 + 100]);
  });

  it('tells which Places are walked to and on from in one go, whatever the limit', () => {
    const near = computeSparseMatrix(graph, matrix.placeNode, 280);
    const { inOneGo } = new PlaceReach(graph, near).between(0, 0, false, 50);
    const told = Object.fromEntries(places.map((place, index) => [place.placeId, inOneGo[index]]));

    expect(told).toEqual({
      inn: true,
      fountain: true,
      gallery: true,
      cafe: false,
      oak: false,
      'far-tower': false,
      apart: false,
    });
  });

  it('answers the same when asked again, and after another question', () => {
    const reach = new PlaceReach(graph, matrix);
    const first = JSON.stringify(reach.between(0, 8, false, 10_000));

    reach.between(4, 2, true, 500);

    expect(JSON.stringify(reach.between(0, 8, false, 10_000))).toBe(first);
  });
});

import type { MapPosition } from '../../../map';

/**
 * Generated cases for the property tests of the request: the same sequence on
 * every run, from a seed the test names, so that a failure can be run again.
 */

/** A generator of numbers from 0 to 1, the same for the same seed (mulberry32). */
export function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The positions a grid is most likely to get wrong: the poles, the equator, the two edges of the map. */
export const edgePositions: readonly MapPosition[] = [
  [0, 0],
  [0, 90],
  [0, -90],
  [180, 0],
  [-180, 0],
  [180, 90],
  [-180, -90],
  [179.999_999, 89.999_999],
  [-179.999_999, -89.999_999],
  [0.000_001, 0.000_001],
  [-0.000_001, -0.000_001],
];

/**
 * Positions anywhere on the globe: the edges first, then `count` more — half
 * spread evenly over longitude and latitude, half close to a pole, where the
 * columns of a grid are few.
 */
export function positions(seed: number, count: number): readonly MapPosition[] {
  const next = sequence(seed);
  const generated: MapPosition[] = [...edgePositions];
  for (let index = 0; index < count; index += 1) {
    const longitude = next() * 360 - 180;
    const nearPole = index % 2 === 1;
    const latitude = nearPole
      ? (next() < 0.5 ? -1 : 1) * (90 - next() ** 3 * 2)
      : next() * 180 - 90;
    generated.push([longitude, latitude]);
  }
  return generated;
}

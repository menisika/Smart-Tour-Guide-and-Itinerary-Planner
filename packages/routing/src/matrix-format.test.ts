import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { RoutingFormatError } from './errors.ts';
import { readMatrix, writeMatrix } from './matrix-format.ts';
import { buildSparseMatrix, type MatrixPair } from './sparse-matrix.ts';
import { littleEndian } from './testing/streets.ts';

/**
 * Three Places and three pairs, byte for byte as `docs/development.md` lays
 * the `PMX` file out. An odd number of pairs shows the padding after `seconds`.
 */
const matrix = buildSparseMatrix({
  travelMode: 'foot',
  placeNode: [5, 9, 2],
  cutOffSeconds: 1800,
  pairs: [
    { from: 0, to: 1, seconds: 120, secondsNoStairs: 150 },
    { from: 1, to: 0, seconds: 120, secondsNoStairs: null },
    { from: 1, to: 2, seconds: 7, secondsNoStairs: 7 },
  ],
});
const file = littleEndian(
  ['u32', 0x31584d50, 1, 0, 3, 3, 1800, 0, 0],
  ['u32', 5, 9, 2],
  ['u32', 0, 1, 3, 3],
  ['u32', 1, 0, 2],
  ['u16', 120, 120, 7, 0],
  ['u16', 150, 0xffff, 7],
);

const WORDS = { placeCount: 3, pairCount: 4, cutOff: 5, firstPair: 8 + 3, to: 8 + 3 + 4 } as const;

function withWord(index: number, value: number): Uint8Array {
  const changed = file.slice();
  new DataView(changed.buffer).setUint32(index * 4, value, true);
  return changed;
}

/** The file with one of its 16-bit times replaced; `seconds` start at byte 72, the others at 80. */
function withTime(byteOffset: number, value: number): Uint8Array {
  const changed = file.slice();
  new DataView(changed.buffer).setUint16(byteOffset, value, true);
  return changed;
}

function problemOf(read: () => unknown): string {
  try {
    read();
  } catch (error) {
    if (error instanceof RoutingFormatError) return error.problem;
    throw error;
  }
  return 'accepted';
}

describe('the PMX file of a sparse matrix', () => {
  it('is written as the layout says: header, placeNode, firstPair, to, seconds, secondsNoStairs', () => {
    expect(writeMatrix(matrix)).toEqual(file);
    // The magic number reads "PMX1" in the file.
    expect([...file.subarray(0, 4)]).toEqual([0x50, 0x4d, 0x58, 0x31]);
  });

  it('is read back as the matrix it was written from', () => {
    expect(readMatrix(file, 'foot')).toEqual(matrix);
  });

  it('survives writing and reading, whatever the pairs', () => {
    const pairsArbitrary = fc.uniqueArray(
      fc.record({
        from: fc.integer({ min: 0, max: 5 }),
        to: fc.integer({ min: 0, max: 5 }),
        seconds: fc.integer({ min: 0, max: 900 }),
        detour: fc.option(fc.integer({ min: 0, max: 900 })),
      }),
      { selector: (pair) => `${pair.from} ${pair.to}` },
    );

    fc.assert(
      fc.property(pairsArbitrary, (generated) => {
        const pairs: MatrixPair[] = generated
          .filter((pair) => pair.from !== pair.to)
          .map(({ from, to, seconds, detour }) => ({
            from,
            to,
            seconds,
            secondsNoStairs: detour === null ? null : seconds + detour,
          }));
        const built = buildSparseMatrix({
          travelMode: 'foot',
          placeNode: [4, 4, 0, 7, 1, 30],
          cutOffSeconds: 1800,
          pairs,
        });

        expect(readMatrix(writeMatrix(built), 'foot')).toEqual(built);
      }),
    );
  });

  it('is read the same from bytes that do not start at a multiple of four', () => {
    const shifted = new Uint8Array(file.length + 3);
    shifted.set(file, 3);

    expect(readMatrix(shifted.subarray(3), 'foot')).toEqual(matrix);
  });

  it.each([
    ['another magic number', () => withWord(0, 0x31524750), 'not-this-format'],
    ['another format version', () => withWord(1, 2), 'unsupported-version'],
    ['a Travel Mode that does not exist', () => withWord(2, 7), 'other-travel-mode'],
    ['a byte too few', () => file.subarray(0, file.length - 1), 'wrong-length'],
    ['a byte too many', () => Uint8Array.from([...file, 0]), 'wrong-length'],
    ['less than a header', () => file.subarray(0, 12), 'wrong-length'],
    ['more Places than its length holds', () => withWord(WORDS.placeCount, 4), 'wrong-length'],
    ['more pairs than its length holds', () => withWord(WORDS.pairCount, 5), 'wrong-length'],
    ['a cut-off above 65 534 seconds', () => withWord(WORDS.cutOff, 65_535), 'broken-structure'],
    ['a time beyond its cut-off', () => withWord(WORDS.cutOff, 119), 'broken-structure'],
    ['a pair to a Place that is not there', () => withWord(WORDS.to + 2, 3), 'broken-structure'],
    ['a pair of a Place with itself', () => withWord(WORDS.to, 0), 'broken-structure'],
    ['pairs of a Place out of order', () => withWord(WORDS.to + 1, 2), 'broken-structure'],
    [
      'pairs that end before they start',
      () => withWord(WORDS.firstPair + 1, 4),
      'broken-structure',
    ],
    ['pairs that belong to no Place', () => withWord(WORDS.firstPair + 3, 2), 'broken-structure'],
    ['a time without stairs below the time with them', () => withTime(80, 119), 'broken-structure'],
  ])('refuses a file with %s', (_, broken, problem) => {
    expect(problemOf(() => readMatrix(broken(), 'foot'))).toBe(problem);
  });

  it('refuses a file of a Travel Mode other than the one asked for', () => {
    expect(problemOf(() => readMatrix(file, 'car'))).toBe('other-travel-mode');
  });
});

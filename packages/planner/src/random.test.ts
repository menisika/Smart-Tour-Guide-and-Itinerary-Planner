import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { seededGenerator } from './random.ts';

const hashes = fc.integer({ min: 0, max: 0xffffffff });
const options = fc.integer({ min: 0, max: 1000 });

function drawn(requestHash: number, optionNumber: number, count: number): number[] {
  const { next } = seededGenerator(requestHash, optionNumber);
  return Array.from({ length: count }, () => next());
}

describe('the seeded generator', () => {
  it('gives whole numbers of 32 bits', () => {
    fc.assert(
      fc.property(hashes, options, (hash, option) => {
        for (const value of drawn(hash, option, 50)) {
          expect(Number.isInteger(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(0xffffffff);
        }
      }),
    );
  });

  it('gives the same sequence for the same request hash and option number', () => {
    fc.assert(
      fc.property(hashes, options, (hash, option) => {
        expect(drawn(hash, option, 50)).toEqual(drawn(hash, option, 50));
      }),
    );
  });

  it('gives another sequence for another option of the same request', () => {
    fc.assert(
      fc.property(hashes, options, options, (hash, option, other) => {
        fc.pre(option !== other);
        expect(drawn(hash, option, 8)).not.toEqual(drawn(hash, other, 8));
      }),
    );
  });

  it('gives another sequence for another request', () => {
    fc.assert(
      fc.property(hashes, hashes, options, (hash, other, option) => {
        fc.pre(hash !== other);
        expect(drawn(hash, option, 8)).not.toEqual(drawn(other, option, 8));
      }),
    );
  });

  it('draws below a bound, and reaches every number below it', () => {
    fc.assert(
      fc.property(hashes, options, fc.integer({ min: 1, max: 65_536 }), (hash, option, bound) => {
        const { below } = seededGenerator(hash, option);
        for (let draw = 0; draw < 50; draw += 1) {
          const value = below(bound);
          expect(Number.isInteger(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThan(bound);
        }
      }),
    );

    const { below } = seededGenerator(1, 0);
    const seen = new Set(Array.from({ length: 400 }, () => below(7)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('spreads its numbers: neither half of the range is left out', () => {
    const values = drawn(123_456_789, 0, 2000);
    const low = values.filter((value) => value < 0x80000000).length;

    expect(low).toBeGreaterThan(900);
    expect(low).toBeLessThan(1100);
  });

  it('keeps its sequence: a change of these numbers changes every seeded Route', () => {
    // Written down once, so that a change of the generator is seen as what it
    // is — a change of the Routes of every stored request (`NFR-2`).
    expect(drawn(0, 0, 3)).toEqual([3_852_740_291, 1_869_569_880, 944_114_139]);
    expect(drawn(0xdeadbeef, 3, 3)).toEqual([3_379_820_884, 1_953_227_368, 1_171_920_611]);
  });
});

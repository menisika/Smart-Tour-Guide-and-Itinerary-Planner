import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { compareIds, wholeQuotient, wholeSquareRoot } from './order.ts';

describe('the order of identifiers', () => {
  it('compares code units, whatever the locale', () => {
    expect(['place-b', 'place-B', 'place-a', 'place-10', 'place-9'].sort(compareIds)).toEqual([
      'place-10',
      'place-9',
      'place-B',
      'place-a',
      'place-b',
    ]);
  });
});

describe('the whole part of a quotient', () => {
  it('rounds toward zero and never gives a negative zero', () => {
    expect(wholeQuotient(7, 2)).toBe(3);
    expect(wholeQuotient(-7, 2)).toBe(-3);
    expect(Object.is(wholeQuotient(-1, 2), 0)).toBe(true);
  });
});

describe('the whole part of a square root', () => {
  it('is the greatest whole number whose square is not above the number', () => {
    expect([0, 1, 2, 3, 4, 8, 9, 10, 99, 100].map(wholeSquareRoot)).toEqual([
      0, 1, 1, 1, 2, 2, 3, 3, 9, 10,
    ]);
  });

  it('is exact over the safe integers', () => {
    fc.assert(
      fc.property(fc.maxSafeNat(), (value) => {
        const root = wholeSquareRoot(value);

        expect(Number.isSafeInteger(root)).toBe(true);
        expect(BigInt(root) ** 2n <= BigInt(value)).toBe(true);
        expect(BigInt(root + 1) ** 2n > BigInt(value)).toBe(true);
      }),
      { numRuns: 2000 },
    );
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 94_906_265 }), (root) => {
        expect(wholeSquareRoot(root * root)).toBe(root);
        if (root > 0) expect(wholeSquareRoot(root * root - 1)).toBe(root - 1);
      }),
      { numRuns: 2000 },
    );
  });
});

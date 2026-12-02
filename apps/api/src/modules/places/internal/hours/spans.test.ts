import { describe, expect, it } from 'vitest';

import { intersectSpans, mergeSpans } from './spans.ts';

describe('spans of seconds', () => {
  it('are merged into ascending spans that neither overlap nor touch', () => {
    expect(
      mergeSpans([
        { from: 50, to: 60 },
        { from: 10, to: 20 },
        { from: 20, to: 30 },
        { from: 25, to: 28 },
        { from: 40, to: 40 },
        { from: 45, to: 44 },
      ]),
    ).toEqual([
      { from: 10, to: 30 },
      { from: 50, to: 60 },
    ]);
  });

  it('intersect where both lists hold a second', () => {
    expect(
      intersectSpans(
        [
          { from: 0, to: 10 },
          { from: 20, to: 40 },
          { from: 50, to: 60 },
        ],
        [
          { from: 5, to: 25 },
          { from: 30, to: 55 },
        ],
      ),
    ).toEqual([
      { from: 5, to: 10 },
      { from: 20, to: 25 },
      { from: 30, to: 40 },
      { from: 50, to: 55 },
    ]);
  });

  it('intersect to nothing with nothing, and when they only touch', () => {
    expect(intersectSpans([{ from: 0, to: 10 }], [])).toEqual([]);
    expect(intersectSpans([{ from: 0, to: 10 }], [{ from: 10, to: 20 }])).toEqual([]);
  });
});

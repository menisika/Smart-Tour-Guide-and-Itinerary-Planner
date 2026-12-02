import { describe, expect, it } from 'vitest';

import { runExcess } from './monotony.ts';
import { groundFor, orderOf } from './testing/grounds.ts';
import { breakOf, placeOf, problemOf } from './testing/problems.ts';

/** Six Places of one kind, two of another, one of a kind the request asks for, and a Break option. */
const ground = groundFor(
  problemOf(
    [
      ...['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((id) => placeOf(id, { kind: 'kind-a' })),
      ...['b1', 'b2'].map((id) => placeOf(id, { kind: 'kind-b' })),
      ...['r1', 'r2', 'r3', 'r4'].map((id) => placeOf(id, { kind: 'kind-asked' })),
      breakOf('break-1'),
    ],
    { requestedKindIds: ['kind-asked'] },
  ),
);
const excess = (ids: readonly string[], runLength = 3) =>
  runExcess(ground, orderOf(ground, ids), runLength);

describe('the count of monotony', () => {
  it('counts nothing on a Route without a long run', () => {
    expect(excess([])).toBe(0);
    expect(excess(['a1'])).toBe(0);
    expect(excess(['a1', 'a2', 'a3'])).toBe(0);
    expect(excess(['a1', 'b1', 'a2', 'b2', 'a3', 'a4', 'a5'])).toBe(0);
  });

  it('counts every Place beyond the run length', () => {
    expect(excess(['a1', 'a2', 'a3', 'a4'])).toBe(1);
    expect(excess(['a1', 'a2', 'a3', 'a4', 'a5', 'a6'])).toBe(3);
    expect(excess(['a1', 'a2', 'a3', 'a4'], 1)).toBe(3);
    expect(excess(['a1', 'a2', 'a3', 'a4'], 4)).toBe(0);
  });

  it('starts a new run after a Place of another kind', () => {
    expect(excess(['a1', 'a2', 'a3', 'b1', 'a4', 'a5', 'a6'])).toBe(0);
    expect(excess(['a1', 'a2', 'a3', 'a4', 'b1', 'a5', 'a6'])).toBe(1);
  });

  it('starts a new run after a Break', () => {
    expect(excess(['a1', 'a2', 'a3', 'break-1', 'a4', 'a5', 'a6'])).toBe(0);
  });

  it('never counts a Place of a kind the request asks for, which ends a run of another kind', () => {
    expect(excess(['r1', 'r2', 'r3', 'r4'])).toBe(0);
    expect(excess(['a1', 'a2', 'r1', 'a3', 'a4'])).toBe(0);
  });
});

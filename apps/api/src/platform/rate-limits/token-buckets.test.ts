import { describe, expect, it } from 'vitest';

import { TokenBuckets } from './token-buckets.ts';

const limit = { maxRequests: 3, windowSeconds: 60 };

/** Takes `times` tokens at one moment and tells how many were given. */
function takeMany(buckets: TokenBuckets, key: string, times: number, nowMs: number): number {
  let given = 0;
  for (let index = 0; index < times; index += 1) {
    if (buckets.take(key, limit, nowMs).allowed) given += 1;
  }
  return given;
}

describe('token buckets of the cheap endpoints', () => {
  it('gives as many requests at once as the limit, and refuses the next', () => {
    const buckets = new TokenBuckets();

    expect(takeMany(buckets, 'a', 3, 0)).toBe(3);
    expect(buckets.take('a', limit, 0).allowed).toBe(false);
  });

  it('says in whole seconds when the next request will pass', () => {
    const buckets = new TokenBuckets();
    takeMany(buckets, 'a', 3, 0);

    // One token comes back every twenty seconds.
    expect(buckets.take('a', limit, 0)).toEqual({ allowed: false, retryAfterSeconds: 20 });
    expect(buckets.take('a', limit, 500)).toEqual({ allowed: false, retryAfterSeconds: 20 });
    expect(buckets.take('a', limit, 19_000)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(buckets.take('a', limit, 20_000)).toEqual({ allowed: true, retryAfterSeconds: 0 });
  });

  it('a refused request takes nothing', () => {
    const buckets = new TokenBuckets();
    takeMany(buckets, 'a', 3, 0);
    takeMany(buckets, 'a', 50, 10_000);

    expect(buckets.take('a', limit, 20_000).allowed).toBe(true);
  });

  it('is full again after the window, and never more than full', () => {
    const buckets = new TokenBuckets();
    takeMany(buckets, 'a', 3, 0);

    expect(takeMany(buckets, 'a', 10, 60_000)).toBe(3);
    expect(takeMany(buckets, 'a', 10, 10 * 60_000)).toBe(3);
  });

  it('gives exactly the limit over every window of a steady flow, with no drift', () => {
    const buckets = new TokenBuckets();
    const odd = { maxRequests: 7, windowSeconds: 3 };
    let given = 0;
    for (let index = 0; index < 7; index += 1) {
      if (buckets.take('a', odd, 0).allowed) given += 1;
    }
    expect(given).toBe(7);

    // A thousand windows later, to the millisecond, the bucket is exactly full again.
    given = 0;
    for (let index = 0; index < 8; index += 1) {
      if (buckets.take('a', odd, 3_000_000).allowed) given += 1;
    }
    expect(given).toBe(7);
  });

  it('keeps the keys apart', () => {
    const buckets = new TokenBuckets();
    takeMany(buckets, 'a', 3, 0);

    expect(buckets.take('b', limit, 0).allowed).toBe(true);
  });

  it('applies a changed limit at once', () => {
    const buckets = new TokenBuckets();
    takeMany(buckets, 'a', 3, 0);

    const tighter = { maxRequests: 1, windowSeconds: 60 };
    expect(buckets.take('a', tighter, 1_000).allowed).toBe(true);
    expect(buckets.take('a', tighter, 1_000)).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });

  it('a clock that steps back gives nothing and breaks nothing', () => {
    const buckets = new TokenBuckets();
    takeMany(buckets, 'a', 3, 100_000);

    expect(buckets.take('a', limit, 50_000).allowed).toBe(false);
  });

  describe('does not grow without bound', () => {
    it('drops the keys that are full again', () => {
      const buckets = new TokenBuckets();
      for (let index = 0; index < 500; index += 1) buckets.take(`key-${index}`, limit, 0);
      expect(buckets.size).toBe(500);

      // Every bucket above lost one token, back after twenty seconds.
      buckets.take('late', limit, 61_000);

      expect(buckets.size).toBe(1);
    });

    it('keeps a key that is still short of full', () => {
      const buckets = new TokenBuckets({ sweepEveryMs: 1_000 });
      takeMany(buckets, 'busy', 3, 50_000);
      buckets.take('other', limit, 61_000);

      expect(buckets.size).toBe(2);
      expect(buckets.take('busy', limit, 61_000).allowed).toBe(false);
    });

    it('holds at most the given number of keys, forgetting the one used longest ago', () => {
      const buckets = new TokenBuckets({ maxBuckets: 3 });
      takeMany(buckets, 'first', 3, 0);
      takeMany(buckets, 'second', 3, 1);
      takeMany(buckets, 'third', 3, 2);
      // Used again, so `second` is now the one used longest ago.
      buckets.take('first', limit, 3);
      buckets.take('fourth', limit, 4);

      expect(buckets.size).toBe(3);
      expect(buckets.take('first', limit, 5).allowed).toBe(false);
      expect(buckets.take('third', limit, 5).allowed).toBe(false);
    });

    it('holds no timer', () => {
      const before = process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
      const buckets = new TokenBuckets();
      takeMany(buckets, 'a', 10, 0);

      const after = process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
      expect(after).toBe(before);
    });
  });
});

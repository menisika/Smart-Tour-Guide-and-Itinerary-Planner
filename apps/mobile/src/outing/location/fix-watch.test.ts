import { describe, expect, it } from 'vitest';

import { createFixWatch } from './fix-watch';

const fix = (timestampMs: number, accuracyMeters = 5) => ({
  timestampMs,
  latitude: 10,
  longitude: -30,
  accuracyMeters,
});

/** A minute that starts on the hour, so that the minutes of the tests are whole. */
const T = 1_795_000_020_000;

describe('the watch over the fixes, for the log of the device check', () => {
  it('reports a silence longer than the limit, and none shorter', () => {
    const watch = createFixWatch({ gapMs: 15_000 });

    expect(watch.observe(fix(T)).gap).toBeNull();
    expect(watch.observe(fix(T + 15_000)).gap).toBeNull();
    expect(watch.observe(fix(T + 31_000)).gap).toEqual({
      fromMs: T + 15_000,
      toMs: T + 31_000,
      seconds: 16,
    });
  });

  it('sums up each minute once the next one begins: how many fixes, how sure', () => {
    const watch = createFixWatch({ gapMs: 15_000 });
    watch.observe(fix(T, 4));
    watch.observe(fix(T + 20_000, 12.4));
    const closing = watch.observe(fix(T + 60_000, 6));

    expect(closing.minute).toEqual({
      startMs: T,
      fixes: 2,
      bestAccuracyMeters: 4,
      worstAccuracyMeters: 12,
    });
    expect(watch.observe(fix(T + 61_000)).minute).toBeNull();
  });

  it('holds no position in anything it reports', () => {
    const watch = createFixWatch({ gapMs: 1000 });
    watch.observe(fix(T));
    const reading = watch.observe(fix(T + 70_000));

    expect(JSON.stringify(reading)).not.toMatch(/latitude|longitude|-30/);
  });
});

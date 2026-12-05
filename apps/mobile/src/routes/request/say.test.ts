import { describe, expect, it } from 'vitest';

import { spareSeconds } from './say';

const HOUR = 3600;
const MINUTE = 60;
/** Ten in the morning, to the second. */
const TEN = 1_796_461_200;

describe('the time to spare', () => {
  it('is counted from the minutes the walk is shown at, so that it agrees with them', () => {
    // 10:00–11:57, the finish at 11:57:40: an hour and three minutes of three hours are left.
    expect(spareSeconds(TEN, TEN + HOUR + 57 * MINUTE + 40, 3 * HOUR)).toBe(HOUR + 3 * MINUTE);
    // 10:00–11:59, the finish at 11:59:50: an hour and a minute.
    expect(spareSeconds(TEN, TEN + HOUR + 59 * MINUTE + 50, 3 * HOUR)).toBe(HOUR + MINUTE);
  });

  it('is never less than nothing', () => {
    expect(spareSeconds(TEN, TEN + 4 * HOUR, 3 * HOUR)).toBe(0);
  });
});

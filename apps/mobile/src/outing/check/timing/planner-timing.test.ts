import { describe, expect, it } from 'vitest';

import { buildMode, NFR4_PHONE_MS, timePlanner, timingProblem } from './planner-timing';

describe('timing the planner on the phone', () => {
  it('plans the fixed problem of 150 candidates, and finds a Route', async () => {
    const timing = await timePlanner({ runs: 1 });

    expect(timing.candidates).toBe(150);
    expect(timing.stops).toBeGreaterThanOrEqual(5);
    expect(timing.runsMs).toHaveLength(1);
  });

  it('gives the first, the median and the slowest run, and holds the slowest to NFR-4', async () => {
    const ticks = [0, 300, 1000, 1900, 2000, 2400, 3000, 3100, 4000, 6500];
    let tick = 0;
    const done: number[] = [];
    const timing = await timePlanner({
      runs: 5,
      clock: () => ticks[tick++] ?? 0,
      onRun: (count) => done.push(count),
      problem: timingProblem(),
    });

    expect(timing.runsMs).toEqual([300, 900, 400, 100, 2500]);
    expect(timing).toMatchObject({ firstMs: 300, medianMs: 400, slowestMs: 2500 });
    // The slowest run, 2.5 s, is over the two seconds of NFR-4.
    expect(NFR4_PHONE_MS).toBe(2000);
    expect(timing.withinLimit).toBe(false);
    expect(done).toEqual([1, 2, 3, 4, 5]);
  });

  it('says a build is in development mode only when it is', () => {
    const global = globalThis as { __DEV__?: boolean };
    const before = global.__DEV__;
    try {
      global.__DEV__ = true;
      expect(buildMode()).toBe('development');
      global.__DEV__ = false;
      expect(buildMode()).toBe('production');
    } finally {
      if (before === undefined) delete global.__DEV__;
      else global.__DEV__ = before;
    }
  });
});

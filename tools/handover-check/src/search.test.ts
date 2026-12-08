import { describe, expect, it } from 'vitest';

import { DEFAULT_BOUNDS, findRoute, NoRouteOfStops, type Offered, type Probe } from './search.ts';

/**
 * A planner that fills the time it is given: a stop every `minutesPerStop`
 * minutes, its three first options one stop apart, a further option one
 * more — no more stops than `most`, and no answer for an Outing longer than
 * `timesOutAfterMinutes`.
 */
function planner(
  minutesPerStop: number,
  most = Number.POSITIVE_INFINITY,
  timesOutAfterMinutes = Number.POSITIVE_INFINITY,
) {
  const asked: Probe[] = [];
  const ask = (probe: Probe): Promise<Offered> => {
    asked.push(probe);
    if (probe.durationSeconds / 60 > timesOutAfterMinutes) {
      return Promise.resolve({ requestId: '', options: [], timedOut: true });
    }
    const base = Math.min(most, Math.floor(probe.durationSeconds / 60 / minutesPerStop));
    const options =
      probe.optionNumber === 0
        ? [0, 1, 2].map((optionNumber) => ({
            optionNumber,
            stops: Math.min(most, base + ([0, -1, 1][optionNumber] ?? 0)),
          }))
        : [{ optionNumber: probe.optionNumber, stops: Math.min(most, base + 2) }];
    return Promise.resolve({ requestId: `request-${String(asked.length)}`, options });
  };
  return { ask, asked };
}

describe('the search for a Route of a number of stops', () => {
  it('finds an option of exactly that many, and says which request and option it is', async () => {
    const { ask, asked } = planner(13);
    const found = await findRoute(ask, 20);
    const last = asked[asked.length - 1];
    expect(found.asks).toBe(asked.length);
    expect(found.requestId).toBe(`request-${String(asked.length)}`);
    expect(found.durationSeconds).toBe(last?.durationSeconds);
    // The option it names has twenty stops by the planner's own count.
    const again = await ask({
      durationSeconds: found.durationSeconds,
      optionNumber: last?.optionNumber ?? 0,
    });
    expect(again.options.find((option) => option.optionNumber === found.optionNumber)?.stops).toBe(
      20,
    );
  });

  it('finds it in a few requests for a planner that fits few stops an hour and for one that fits many', async () => {
    for (const minutesPerStop of [4, 7, 9, 13, 17, 23, 29]) {
      const { ask, asked } = planner(minutesPerStop);
      const found = await findRoute(ask, 20);
      expect(found.asks, `${String(minutesPerStop)} minutes a stop`).toBe(asked.length);
      expect(asked.length, `${String(minutesPerStop)} minutes a stop`).toBeLessThanOrEqual(6);
    }
  });

  it('asks only lengths within its bounds, in whole minutes', async () => {
    const { ask, asked } = planner(37, 12);
    await expect(findRoute(ask, 20)).rejects.toBeInstanceOf(NoRouteOfStops);
    expect(asked.length).toBeGreaterThan(0);
    for (const probe of asked) {
      expect(probe.durationSeconds).toBeGreaterThanOrEqual(DEFAULT_BOUNDS.minSeconds);
      expect(probe.durationSeconds).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxSeconds);
      expect(probe.durationSeconds % 60).toBe(0);
    }
  });

  it('gives up after its most requests at the latest, saying what it saw by length', async () => {
    const { ask, asked } = planner(13, 7);
    const failure = await findRoute(ask, 20).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(NoRouteOfStops);
    expect(asked.length).toBeLessThanOrEqual(DEFAULT_BOUNDS.maxAsks);
    const { seen, message } = failure as NoRouteOfStops;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((one) => one.stops.every((stops) => stops <= 7))).toBe(true);
    expect(message).toMatch(
      /^No option of 20 stops was offered\. Stops seen by length of the Outing: \d+ min: /,
    );
  });

  it('goes longer when nothing fits a short Outing', async () => {
    const ask = (probe: Probe): Promise<Offered> =>
      Promise.resolve({
        requestId: 'request',
        options:
          probe.durationSeconds < 4 * 3_600
            ? []
            : [
                {
                  optionNumber: probe.optionNumber,
                  stops: Math.floor(probe.durationSeconds / 900),
                },
              ],
      });
    const found = await findRoute(ask, 20);
    expect(found.durationSeconds).toBe(20 * 900);
  });

  it('goes shorter when the planner runs out of time, and finds the number below it', async () => {
    const { ask, asked } = planner(9, Number.POSITIVE_INFINITY, 120);
    const found = await findRoute(ask, 13);
    expect(found.durationSeconds).toBeLessThanOrEqual(120 * 60);
    expect(asked[0]?.durationSeconds).toBe(DEFAULT_BOUNDS.firstSeconds);
  });

  it('says so when the number lies only where the planner runs out of time', async () => {
    const failure = await findRoute(planner(20, Number.POSITIVE_INFINITY, 300).ask, 20).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(NoRouteOfStops);
    expect((failure as NoRouteOfStops).message).toContain('the planner ran out of time');
  });
});

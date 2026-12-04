import { type INestApplicationContext, Logger } from '@nestjs/common';
import type { RouteCharacter, RouteRun, RouteRunEntry } from '@promenade/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { batchJobs } from './registry.ts';
import {
  createRouteRunJob,
  entryLine,
  measureLines,
  routeRunArguments,
  RouteRunUsageError,
} from './route-run.job.ts';

const app = {} as INestApplicationContext;

afterEach(() => {
  vi.restoreAllMocks();
});

const entry = (more: Partial<RouteRunEntry>): RouteRunEntry => ({
  position: 0,
  label: 'an hour from the square',
  request: {} as RouteRunEntry['request'],
  response: null,
  errorCode: 'planning.outside-any-city',
  timings: null,
  ...more,
});

const run: RouteRun = {
  runId: '7d0e2b1c-41a9-4c2e-9d3f-6a1b2c3d4e5f',
  name: 'a-run',
  cityId: 'city-a',
  startedAt: 1_900_000_000,
  finishedAt: 1_900_000_007,
  requestCount: 1,
  entries: [{ ...entry({}), measures: [] }],
};

describe('the job route-run', () => {
  it('is one of the jobs of the image', () => {
    expect(batchJobs.map((job) => job.name)).toContain('route-run');
  });

  it('records the run named on the command line, and says where its page is', async () => {
    const recordFile = vi.fn(() => Promise.resolve(run));
    const said: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
      said.push(String(message));
    });

    await createRouteRunJob(() => ({ recordFile })).run(app, ['a-run']);

    expect(recordFile).toHaveBeenCalledWith('a-run');
    expect(said[0]).toContain(run.runId);
    expect(said[1]).toBe(' 1. an hour from the square: refused: planning.outside-any-city');
    expect(said.at(-1)).toBe(
      `The page of the local environment draws it: /routes-check?run=${run.runId}`,
    );
  });

  it('reads exactly one name', () => {
    expect(routeRunArguments(['a-run'])).toBe('a-run');
    expect(() => routeRunArguments([])).toThrow(RouteRunUsageError);
    expect(() => routeRunArguments(['a-run', 'another'])).toThrow(RouteRunUsageError);
  });

  it('says in one line what a request came to and how long it took', () => {
    expect(
      entryLine(
        entry({
          position: 9,
          response: {
            answer: {
              outcome: 'infeasible',
              reason: 'nothing-fits',
              relaxations: [],
            },
          } as never,
          errorCode: null,
          timings: { prepareMillis: 12, planMillis: 340, totalMillis: 360 },
        }),
      ),
    ).toBe(
      '10. an hour from the square: nothing fits: nothing-fits, 0 ways out — prepare 12 ms, plan 340 ms, total 360 ms',
    );
  });

  it('says under a request the measures of each of its options', () => {
    const offered = (optionNumber: number, character: RouteCharacter) => ({
      route: { optionNumber, character },
    });
    expect(
      measureLines({
        ...entry({
          response: {
            answer: { outcome: 'options', routes: [offered(0, 'classic'), offered(1, 'unusual')] },
          } as never,
          errorCode: null,
        }),
        measures: [
          {
            optionNumber: 0,
            timeUsedPercent: 83,
            stopCount: 4,
            stopsPerHourTenths: 16,
            insidePercent: 25,
            repeatedPercent: 50,
          },
          {
            optionNumber: 1,
            timeUsedPercent: 50,
            stopCount: 1,
            stopsPerHourTenths: 7,
            insidePercent: 0,
            repeatedPercent: 100,
          },
        ],
      }),
    ).toEqual([
      '    classic: 83 % of the time, 4 stops (1.6 an hour), 25 % inside, 50 % in another option',
      '    unusual: 50 % of the time, 1 stop (0.7 an hour), 0 % inside, 100 % in another option',
    ]);
    expect(measureLines({ ...entry({}), measures: [] })).toEqual([]);
  });
});

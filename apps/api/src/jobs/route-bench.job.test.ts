import { type INestApplicationContext, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RouteBench, RouteBenchEntry } from '../modules/planning/index.ts';
import { batchJobs } from './registry.ts';
import {
  BENCH_SEED,
  benchEntryLine,
  benchSummary,
  createRouteBenchJob,
  GENERATED_REQUESTS,
  percentile,
  routeBenchArguments,
  RouteBenchFailedError,
  RouteBenchUsageError,
} from './route-bench.job.ts';

const app = {} as INestApplicationContext;

afterEach(() => {
  vi.restoreAllMocks();
});

const entry = (more: Partial<RouteBenchEntry>): RouteBenchEntry => ({
  position: 0,
  label: 'an hour from the square',
  generated: false,
  outcome: 'options',
  optionCount: 3,
  errorCode: null,
  millis: [1200],
  distinctAnswers: 1,
  ...more,
});

/** A benchmark of twenty requests, one a second slower than the one before. */
const bench = (more: (position: number) => Partial<RouteBenchEntry> = () => ({})): RouteBench => ({
  name: 'a-run',
  cityId: 'city-a',
  repetitions: 1,
  entries: Array.from({ length: 20 }, (_unused, position) =>
    entry({
      position,
      generated: position >= 2,
      millis: [(position + 1) * 100],
      ...more(position),
    }),
  ),
});

const listening = () => {
  const said: string[] = [];
  vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => {
    said.push(String(message));
  });
  return said;
};

describe('the job route-bench (S1.1-12)', () => {
  it('is one of the jobs of the image', () => {
    expect(batchJobs.map((job) => job.name)).toContain('route-bench');
  });

  it('times the run named with a hundred generated requests, and prints the percentiles', async () => {
    const run = vi.fn(() => Promise.resolve(bench()));
    const said = listening();

    await createRouteBenchJob(() => ({ benchFile: run })).run(app, ['a-run']);

    expect(run).toHaveBeenCalledWith('a-run', {
      generated: GENERATED_REQUESTS,
      seed: BENCH_SEED,
      repetitions: 1,
    });
    expect(GENERATED_REQUESTS).toBe(100);
    expect(said).toHaveLength(22);
    expect(said[20]).toContain('2 requests of the file and 18 generated, 1 time each — 20 answers');
    expect(said[21]).toContain(
      'p50 1000 ms, p95 1900 ms, the slowest 2000 ms; the first request 100 ms',
    );
  });

  it('fails when the 95th percentile is over three seconds', async () => {
    listening();
    const slow = bench((position) => ({ millis: [position < 18 ? 500 : 3100] }));

    await expect(
      createRouteBenchJob(() => ({ benchFile: () => Promise.resolve(slow) })).run(app, ['a-run']),
    ).rejects.toThrow(
      new RouteBenchFailedError(['The 95th percentile, 3100 ms, is over 3000 ms.']),
    );
  });

  it('fails when the first request took more than six seconds', async () => {
    listening();
    const cold = bench((position) => ({ millis: [position === 0 ? 6100 : 500] }));

    await expect(
      createRouteBenchJob(() => ({ benchFile: () => Promise.resolve(cold) })).run(app, ['a-run']),
    ).rejects.toThrow(new RouteBenchFailedError(['The first request, 6100 ms, is over 6000 ms.']));
  });

  it('fails when a search outlasted the limit, though the percentile holds', async () => {
    listening();
    const one = bench((position) =>
      position === 7
        ? { outcome: 'refused', errorCode: 'planning.timed-out', optionCount: 0, millis: [10_000] }
        : { millis: [500] },
    );

    await expect(
      createRouteBenchJob(() => ({ benchFile: () => Promise.resolve(one) })).run(app, ['a-run']),
    ).rejects.toThrow(
      new RouteBenchFailedError(['1 search outlasted the limit (planning.timed-out).']),
    );
  });

  it('fails when the repetitions of a request gave different answers, and names it', async () => {
    const said = listening();
    const unstable = {
      ...bench((position) => ({ millis: [100, 100], distinctAnswers: position === 3 ? 2 : 1 })),
      repetitions: 2,
    };

    await expect(
      createRouteBenchJob(() => ({ benchFile: () => Promise.resolve(unstable) })).run(app, [
        'a-run',
        '--repeat',
        '2',
      ]),
    ).rejects.toThrow('1 request was answered differently: an hour from the square.');
    expect(said.some((line) => line.includes('the same answer all'))).toBe(false);
  });

  it('says so when every repetition gave the same answers', async () => {
    const said = listening();
    const repeated = { ...bench(() => ({ millis: [100, 120, 90] })), repetitions: 3 };

    await createRouteBenchJob(() => ({ benchFile: () => Promise.resolve(repeated) })).run(app, [
      'a-run',
      '--repeat',
      '3',
    ]);

    expect(said.at(-1)).toBe('Every request gave the same answer all 3 times (NFR-2).');
  });

  it('reads a name and, after it, how many times to send each request', () => {
    expect(routeBenchArguments(['a-run'])).toEqual({ name: 'a-run', repetitions: 1 });
    expect(routeBenchArguments(['a-run', '--repeat', '10'])).toEqual({
      name: 'a-run',
      repetitions: 10,
    });
    for (const wrong of [
      [],
      ['--repeat', '2'],
      ['a-run', '--repeat'],
      ['a-run', '--repeat', '0'],
      ['a-run', '--repeat', '21'],
      ['a-run', '--repeat', '2.5'],
      ['a-run', 'another'],
    ]) {
      expect(() => routeBenchArguments(wrong)).toThrow(RouteBenchUsageError);
    }
  });

  it('takes a percentile by the nearest rank', () => {
    const hundred = Array.from({ length: 100 }, (_unused, index) => index + 1);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([1, 2, 3], 95)).toBe(3);
    expect(percentile([], 95)).toBe(0);
  });

  it('counts the refusals by code, and times them as answers', () => {
    const summary = benchSummary(
      bench((position) =>
        position === 4 || position === 9
          ? { outcome: 'refused', errorCode: 'planning.timed-out', millis: [10_000] }
          : {},
      ),
    );
    expect(summary.refused).toEqual(new Map([['planning.timed-out', 2]]));
    expect(summary.max).toBe(10_000);
    expect(summary.answers).toBe(20);
  });

  it('says in one line what a request came to and how long it took', () => {
    expect(benchEntryLine(entry({ position: 11 }))).toBe(
      ' 12.  1200 ms 3 options — an hour from the square',
    );
    expect(
      benchEntryLine(
        entry({ outcome: 'refused', errorCode: 'planning.timed-out', millis: [10_002, 10_001] }),
      ),
    ).toBe('  1. 10002 ms refused: planning.timed-out (10002, 10001 ms) — an hour from the square');
    expect(
      benchEntryLine(entry({ outcome: 'infeasible', optionCount: 0, distinctAnswers: 2 })),
    ).toBe('  1.  1200 ms infeasible — an hour from the square — 2 DIFFERENT ANSWERS');
  });
});

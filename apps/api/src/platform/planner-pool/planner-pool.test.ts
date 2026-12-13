import { Logger } from '@nestjs/common';
import { type PlanningProblem, stopRefOf } from '@promenade/contracts';
import { samplePlanningProblems } from '@promenade/contracts/testing';
import {
  applyLocalEdit,
  chooseSpares,
  currentPlannerConfig,
  planFirstOptions,
  planRoute,
} from '@promenade/planner';
import { verifyRoute } from '@promenade/verifier';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  type CheckedAnswer,
  type CheckedOptions,
  PlannerPool,
  PlannerPoolBusyError,
  PlannerPoolClosedError,
  type PlannerPoolOptions,
  PlannerRunError,
  PlannerThreadError,
  PlannerTimedOutError,
} from './planner-pool.ts';
import { type Stage, stagedWorker } from './testing/stage.ts';

/**
 * What nearly every test of this file waits for is a cold thread, and a thread
 * starts cold every time: from sources Node.js strips the types of the planner,
 * the verifier and `contracts` — some 200 ms of one core, and a test that
 * loses a thread starts two. The time is CPU time, so beside other suites,
 * image builds and an emulator it grows with the load: measured at a load
 * average of 45 on 14 cores (70 busy processes), the loss tests took 2.3 s to
 * 4.7 s against 0.6 s on a quiet machine, and failed the default five seconds
 * on a loaded one. Built, the thread is plain JavaScript and starts in a few
 * milliseconds, so this is a property of the test's set-up, not of the pool.
 * The budget is about six times the slowest measured run; a hang still fails.
 */
vi.setConfig({ testTimeout: 30_000 });

/** Any whole number: the same problems on every machine and in every run. */
const SEED = 4104;
const REPETITIONS = 10;

/** Generated problems, each naming the configuration the planner plans with today. */
const problems: PlanningProblem[] = samplePlanningProblems(SEED, 40).map((generated) => ({
  ...generated,
  versions: { ...generated.versions, plannerConfigId: currentPlannerConfig.id },
}));

function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('The list is empty.');
  return item;
}

const problem = first(problems);

/** What the pool must answer: the planner and the verifier, run here, on the thread of the test. */
function onThisThread(planned: PlanningProblem): CheckedAnswer {
  const answer = planRoute(planned);
  return {
    answer,
    violations: answer.outcome === 'route' ? verifyRoute(planned, answer.route) : [],
    spares: [],
  };
}

/** What the pool must answer for the first options: planned here, each Route checked here. */
function firstOnThisThread(planned: PlanningProblem): CheckedOptions {
  const answer = planFirstOptions(planned);
  return {
    answer,
    violations:
      answer.outcome === 'options'
        ? answer.routes.map((route) =>
            verifyRoute({ ...planned, optionNumber: route.optionNumber }, route),
          )
        : [],
    spares: answer.outcome === 'options' ? answer.routes.map(() => []) : [],
  };
}

/** The bytes of an answer as they would leave the server. */
const bytesOf = (checked: CheckedAnswer | CheckedOptions): string => JSON.stringify(checked);

/** Every pool a test made; each is closed when its test ends, held threads included. */
const pools: PlannerPool[] = [];
const stages: Stage[] = [];

function poolOf(options: PlannerPoolOptions): PlannerPool {
  const pool = new PlannerPool(options);
  pools.push(pool);
  return pool;
}

function stagedPoolOf(options: PlannerPoolOptions): { pool: PlannerPool; stage: Stage } {
  const stage = stagedWorker();
  const pool = new PlannerPool(options, stage.source);
  pools.push(pool);
  stages.push(stage);
  return { pool, stage };
}

beforeAll(() => {
  // The pool logs the thread it loses; the tests that lose one on purpose do not need it.
  Logger.overrideLogger(false);
});

afterEach(async () => {
  for (const stage of stages.splice(0)) stage.release();
  await Promise.all(pools.splice(0).map((pool) => pool.close()));
});

describe('the reproducibility suite, with the planner running in the pool (NFR-2)', () => {
  it('answers every problem with the same bytes ten times over, and the same as this thread', async () => {
    const pool = poolOf({
      size: 3,
      queueLength: problems.length * REPETITIONS,
      timeoutSeconds: 60,
    });

    // All at once, so that the repetitions of one problem land on different threads.
    const runs = problems.map((planned) =>
      Promise.all(Array.from({ length: REPETITIONS }, () => pool.plan(planned))),
    );

    for (const [index, planned] of problems.entries()) {
      const expected = bytesOf(onThisThread(planned));
      const repetitions = await first(runs.slice(index));

      expect(repetitions).toHaveLength(REPETITIONS);
      for (const checked of repetitions) expect(bytesOf(checked)).toBe(expected);
    }

    expect(pool.load()).toMatchObject({ threads: 3, started: 3 });
  });

  it('is tested on problems that have Routes with stops', () => {
    const withStops = problems.filter((planned) => {
      const answer = planRoute(planned);
      return answer.outcome === 'route' && answer.route.stops.length > 0;
    });

    expect(withStops.length).toBeGreaterThan(0);
  });

  it('hands back the violations the verifier finds, none for a Route of the planner', async () => {
    const pool = poolOf({ size: 1, queueLength: 0, timeoutSeconds: 60 });

    const checked = await pool.plan(problem);

    expect(checked).toEqual(onThisThread(problem));
    expect(checked.violations).toEqual([]);
  });
});

describe('the first options of a request, in one run of a thread', () => {
  it('are the same bytes ten times over, and the same as this thread', async () => {
    const sample = problems.slice(0, 10);
    const pool = poolOf({ size: 3, queueLength: sample.length * REPETITIONS, timeoutSeconds: 60 });

    const runs = sample.map((planned) =>
      Promise.all(Array.from({ length: REPETITIONS }, () => pool.planFirstOptions(planned))),
    );

    for (const [index, planned] of sample.entries()) {
      const expected = bytesOf(firstOnThisThread(planned));
      const repetitions = await first(runs.slice(index));

      expect(repetitions).toHaveLength(REPETITIONS);
      for (const checked of repetitions) expect(bytesOf(checked)).toBe(expected);
    }
  });

  it('are each the Route a run of its own number gives, with what the verifier finds in it', async () => {
    const pool = poolOf({ size: 1, queueLength: 0, timeoutSeconds: 60 });

    for (const planned of problems.slice(0, 10)) {
      const { answer, violations } = await pool.planFirstOptions(planned);
      if (answer.outcome !== 'options') {
        expect((await pool.plan({ ...planned, optionNumber: 0 })).answer).toEqual(answer);
        continue;
      }
      for (const [index, route] of answer.routes.entries()) {
        const alone = await pool.plan({ ...planned, optionNumber: route.optionNumber });
        expect(alone).toEqual({
          answer: { outcome: 'route', route },
          violations: violations[index],
          spares: [],
        });
      }
    }
  });
});

describe('a plan past the limit', () => {
  it('is refused with the stable code, its thread is stopped, and a new one takes the requests that wait', async () => {
    const { pool, stage } = stagedPoolOf({ size: 1, queueLength: 1, timeoutSeconds: 2 });
    stage.hold();

    const late = pool.plan(problem).catch((error: unknown) => error);
    const waiting = pool.plan(problem);
    await stage.whenBegun(1);

    const refusal = await late;
    expect(refusal).toBeInstanceOf(PlannerTimedOutError);
    expect(refusal).toMatchObject({ code: 'planning.timed-out' });

    // Nothing of the stopped run is answered; the next request is planned in full.
    stage.release();
    await expect(waiting).resolves.toEqual(onThisThread(problem));
    expect(pool.load()).toEqual({ threads: 1, running: 0, waiting: 0, started: 2 });
  });

  it('is not reached by a plan that answers in time: its limit ends with it', async () => {
    const pool = poolOf({ size: 1, queueLength: 0, timeoutSeconds: 2 });

    await pool.plan(problem);
    await new Promise((resolve) => setTimeout(resolve, 2_500));

    // The thread was not stopped after it answered.
    expect(pool.load()).toEqual({ threads: 1, running: 0, waiting: 0, started: 1 });
  });
});

describe('threads', () => {
  it('are started when a request needs one, and load the planner once for all their requests', async () => {
    const pool = poolOf({ size: 1, queueLength: 0, timeoutSeconds: 60 });
    expect(pool.load()).toEqual({ threads: 0, running: 0, waiting: 0, started: 0 });

    for (const planned of problems.slice(0, 5)) await pool.plan(planned);

    expect(pool.load()).toEqual({ threads: 1, running: 0, waiting: 0, started: 1 });
  });

  it('plan one request at a time; the others wait their turn', async () => {
    const { pool, stage } = stagedPoolOf({ size: 2, queueLength: 3, timeoutSeconds: 60 });
    stage.hold();

    const runs = Array.from({ length: 5 }, () => pool.plan(problem));
    await stage.whenBegun(2);

    expect(pool.load()).toEqual({ threads: 2, running: 2, waiting: 3, started: 2 });
    // Both threads are held on their request, and neither took a second one.
    expect(stage.begun()).toBe(2);

    stage.release();
    const expected = onThisThread(problem);
    expect(await Promise.all(runs)).toEqual(Array.from({ length: 5 }, () => expected));

    expect(stage.begun()).toBe(5);
    expect(pool.load()).toEqual({ threads: 2, running: 0, waiting: 0, started: 2 });
  });

  it('take the waiting requests in the order they came', async () => {
    const { pool, stage } = stagedPoolOf({ size: 1, queueLength: 4, timeoutSeconds: 60 });
    stage.hold();

    const answered: number[] = [];
    const runs = problems.slice(0, 5).map((planned, index) =>
      pool.plan(planned).then(() => {
        answered.push(index);
      }),
    );
    await stage.whenBegun(1);
    stage.release();
    await Promise.all(runs);

    expect(answered).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('a full queue', () => {
  it('refuses one request more with the stable code, at once, and serves again when there is room', async () => {
    const { pool, stage } = stagedPoolOf({ size: 2, queueLength: 1, timeoutSeconds: 60 });
    stage.hold();

    const accepted = Array.from({ length: 3 }, () => pool.plan(problem));
    await stage.whenBegun(2);

    // The threads are still held: the refusal did not wait for any of them.
    const refusal = await pool.plan(problem).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(PlannerPoolBusyError);
    expect(refusal).toMatchObject({ code: 'server.busy' });
    expect(pool.load()).toMatchObject({ running: 2, waiting: 1 });

    stage.release();
    await Promise.all(accepted);

    await expect(pool.plan(problem)).resolves.toEqual(onThisThread(problem));
  });

  it('with no queue at all, takes as many requests as it has threads', async () => {
    const { pool, stage } = stagedPoolOf({ size: 1, queueLength: 0, timeoutSeconds: 60 });
    stage.hold();

    const accepted = pool.plan(problem);
    await stage.whenBegun(1);
    await expect(pool.plan(problem)).rejects.toBeInstanceOf(PlannerPoolBusyError);

    stage.release();
    await expect(accepted).resolves.toEqual(onThisThread(problem));
  });
});

describe('what goes wrong', () => {
  it('a planner that throws fails its own request, and the thread plans the next one', async () => {
    const pool = poolOf({ size: 1, queueLength: 0, timeoutSeconds: 60 });

    // The problem reaches the thread — its matrix is sound — and the planner fails on it.
    const failing = { ...problem, candidates: null } as unknown as PlanningProblem;
    const failure = await pool.plan(failing).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PlannerRunError);
    expect((failure as PlannerRunError).failure.name).toBe('TypeError');
    await expect(pool.plan(problem)).resolves.toEqual(onThisThread(problem));
    expect(pool.load()).toMatchObject({ threads: 1, started: 1 });
  });

  it('refuses what is not plain data, and the thread plans the next request', async () => {
    const pool = poolOf({ size: 1, queueLength: 0, timeoutSeconds: 60 });
    const withCode = { ...problem, compare: () => 0 } as PlanningProblem;

    await expect(pool.plan(withCode)).rejects.toMatchObject({ name: 'DataCloneError' });

    await expect(pool.plan(problem)).resolves.toEqual(onThisThread(problem));
    expect(pool.load()).toMatchObject({ threads: 1, running: 0, started: 1 });
  });

  it.each(['throw', 'exit'] as const)(
    'a thread lost by "%s" fails its request, and a new thread takes those that wait',
    async (how) => {
      const { pool, stage } = stagedPoolOf({ size: 1, queueLength: 2, timeoutSeconds: 60 });
      stage.hold();

      const lost = pool.plan(problem).catch((error: unknown) => error);
      const waiting = [pool.plan(problem), pool.plan(problem)];
      await stage.whenBegun(1);
      stage.failNext(how);
      stage.release();

      expect(await lost).toBeInstanceOf(PlannerThreadError);
      const expected = onThisThread(problem);
      expect(await Promise.all(waiting)).toEqual([expected, expected]);
      expect(pool.load()).toEqual({ threads: 1, running: 0, waiting: 0, started: 2 });
    },
  );

  it('a thread whose file cannot be loaded fails the request instead of hanging it', async () => {
    const pool = new PlannerPool(
      { size: 1, queueLength: 0, timeoutSeconds: 60 },
      { url: new URL('./testing/no-such.worker.ts', import.meta.url) },
    );
    pools.push(pool);

    await expect(pool.plan(problem)).rejects.toBeInstanceOf(PlannerThreadError);
    expect(pool.load()).toMatchObject({ threads: 0, running: 0 });
  });
});

describe('closing the pool', () => {
  it('stops the threads, even one in the middle of a plan, and rejects what was not answered', async () => {
    const { pool, stage } = stagedPoolOf({ size: 1, queueLength: 1, timeoutSeconds: 60 });
    stage.hold();

    const running = pool.plan(problem).catch((error: unknown) => error);
    const waiting = pool.plan(problem).catch((error: unknown) => error);
    await stage.whenBegun(1);

    await pool.close();

    expect(await running).toBeInstanceOf(PlannerPoolClosedError);
    expect(await waiting).toBeInstanceOf(PlannerPoolClosedError);
    expect(pool.load()).toEqual({ threads: 0, running: 0, waiting: 0, started: 1 });
    await expect(pool.plan(problem)).rejects.toBeInstanceOf(PlannerPoolClosedError);
  });
});

describe('the numbers of the pool', () => {
  it.each([
    { size: 0, queueLength: 0, timeoutSeconds: 60 },
    { size: -1, queueLength: 0, timeoutSeconds: 60 },
    { size: 1.5, queueLength: 0, timeoutSeconds: 60 },
    { size: 1, queueLength: -1, timeoutSeconds: 60 },
    { size: 1, queueLength: 0.5, timeoutSeconds: 60 },
    { size: Number.NaN, queueLength: 0, timeoutSeconds: 60 },
    { size: 1, queueLength: 0, timeoutSeconds: 0 },
    { size: 1, queueLength: 0, timeoutSeconds: 2.5 },
  ])(
    'refuses $size threads with a queue of $queueLength and a limit of $timeoutSeconds s',
    (options) => {
      expect(() => new PlannerPool(options)).toThrow(RangeError);
    },
  );
});

describe('edits and spare Places in the pool (ADR-0009, point 5, as amended)', () => {
  it('chooses the spare Places and applies an edit as the planner does on this thread', async () => {
    const pool = poolOf({ size: 2, queueLength: problems.length * 3, timeoutSeconds: 60 });
    let edited = 0;

    for (const planned of problems) {
      const answer = planRoute(planned);
      if (answer.outcome !== 'route') continue;
      const { route } = answer;

      const checked = await pool.plan(planned, 2);
      expect(checked.spares).toEqual(chooseSpares(planned, route, 2, verifyRoute));
      expect(await pool.spares(planned, route, 2)).toEqual(checked.spares);

      const stop = route.stops[0];
      if (stop === undefined) continue;
      const edit = { op: 'remove', stop: stopRefOf(stop) } as const;
      const here = applyLocalEdit(planned, route, edit, verifyRoute);
      const there = await pool.edit(planned, route, edit);
      expect(there).toEqual(
        here.applied
          ? {
              applied: true,
              route: here.route,
              pinnedPlaceIds: here.problem.pinnedPlaceIds,
              violations: here.violations,
            }
          : here,
      );
      edited += 1;
    }
    expect(edited).toBeGreaterThan(0);
  });
});

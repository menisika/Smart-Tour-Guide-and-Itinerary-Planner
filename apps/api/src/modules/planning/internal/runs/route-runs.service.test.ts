import {
  type RouteRequest,
  type RouteRun,
  routeRunSchema,
  type RouteRunSummary,
} from '@promenade/contracts';
import { afterAll, describe, expect, it } from 'vitest';

import type { Transaction, UnitOfWork } from '../../../../platform/database/index.ts';
import { PlannerPool } from '../../../../platform/planner-pool/index.ts';
import { LoadedCities } from '../loaded-cities.ts';
import type { Plan } from '../offer-routes.ts';
import { PlanningService } from '../planning.service.ts';
import { defaultPlanningSettings } from '../planning.settings.ts';
import type { RouteRequestStore } from '../route-request.store.ts';
import { CostlyRequestsDouble, routeRequest, StoredRequestsDouble } from '../testing/requests.ts';
import { onTheStreet, PlacesDouble, TOWN_ID, TUESDAY_MORNING } from '../testing/town.ts';
import type { RouteRunStore, RunToStore } from './route-run.store.ts';
import { RouteRunCityError, RouteRunsService } from './route-runs.service.ts';
import type { RouteRunFile } from './run-file.ts';
import type { StoredRouteRun } from './run-measures.ts';
import { poolOfPlan } from '../testing/pool-of-plan.ts';
import { photosDouble } from '../testing/photos.ts';

/** The real pool: every Route of a run is planned and verified in a thread, as in production. */
const pool = new PlannerPool({ size: 1, queueLength: 8, timeoutSeconds: 60 });

afterAll(async () => {
  await pool.close();
});

/**
 * The store of runs in memory, read back as the base reads it: the timings of
 * an answered request are those of the Route request it was stored as, and no
 * request has measures — the base keeps none.
 */
class RunStoreDouble {
  readonly runs: RunToStore[] = [];

  constructor(private readonly requests: StoredRequestsDouble) {}

  insert(_tx: Transaction, run: RunToStore): Promise<void> {
    this.runs.push(structuredClone(run));
    return Promise.resolve();
  }

  list(): Promise<readonly RouteRunSummary[]> {
    return Promise.resolve(
      [...this.runs].reverse().map((run) => ({
        runId: run.runId,
        name: run.name,
        cityId: run.cityId,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        requestCount: run.entries.length,
      })),
    );
  }

  read(runId: string): Promise<StoredRouteRun | null> {
    const run = this.runs.find((one) => one.runId === runId);
    if (run === undefined) return Promise.resolve(null);
    return Promise.resolve({
      runId: run.runId,
      name: run.name,
      cityId: run.cityId,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      requestCount: run.entries.length,
      entries: run.entries.map((entry) => {
        const response = 'response' in entry.answer ? entry.answer.response : null;
        const stored = this.requests.stored.find((one) => one.requestId === response?.requestId);
        return {
          position: entry.position,
          label: entry.label,
          request: entry.request,
          response,
          errorCode: 'errorCode' in entry.answer ? entry.answer.errorCode : null,
          timings: stored?.timings ?? null,
        };
      }),
    });
  }
}

interface Stage {
  readonly runs: RouteRunsService;
  readonly places: PlacesDouble;
  readonly requests: StoredRequestsDouble;
  readonly store: RunStoreDouble;
  readonly costly: CostlyRequestsDouble;
}

function stage(options: { readonly plan?: Plan } = {}): Stage {
  const places = new PlacesDouble();
  const cities = new LoadedCities(places);
  const requests = new StoredRequestsDouble();
  const costly = new CostlyRequestsDouble();
  let clock = TUESDAY_MORNING - 3600;
  const tick = () => {
    clock += 1;
    return clock;
  };
  const planning = new PlanningService(
    cities,
    options.plan === undefined ? pool : poolOfPlan(options.plan),
    requests.store as unknown as RouteRequestStore,
    requests.unitOfWork as unknown as UnitOfWork,
    costly,
    defaultPlanningSettings,
    tick,
    photosDouble(),
  );
  const store = new RunStoreDouble(requests);
  const runs = new RouteRunsService(
    planning,
    cities,
    store as unknown as RouteRunStore,
    requests.unitOfWork as unknown as UnitOfWork,
    tick,
  );
  return { runs, places, requests, store, costly };
}

/** A file of requests in the town of the tests, each with its label; the city comes from the town. */
function fileOf(...asked: readonly (readonly [string, RouteRequest])[]): RouteRunFile {
  return {
    cityId: TOWN_ID,
    requests: asked.map(([label, request]) => {
      const { cityId: _city, when, ...rest } = request;
      const startAt = when.kind === 'at' ? when.startAt : TUESDAY_MORNING;
      return { label, leavesAt: new Date(startAt * 1000).toISOString(), request: rest };
    }),
  };
}

const threeRequests = fileOf(
  ['forty minutes along the street', routeRequest()],
  ['five minutes, too short for any Place', routeRequest({ durationSeconds: 300 })],
  [
    'a start far from the town',
    routeRequest({ start: { kind: 'point', latitude: 40, longitude: 40 } }),
  ],
);

describe('a named run of Route requests', () => {
  it('keeps each request of its file with its answer and timings, in the order of the file', async () => {
    const { runs, requests } = stage();

    const run = await runs.record('three', threeRequests);

    expect(routeRunSchema.parse(run)).toEqual(run);
    expect(run).toMatchObject({ name: 'three', cityId: TOWN_ID, requestCount: 3 });
    expect(run.finishedAt).toBeGreaterThanOrEqual(run.startedAt);
    expect(run.entries.map((entry) => [entry.position, entry.label])).toEqual([
      [0, 'forty minutes along the street'],
      [1, 'five minutes, too short for any Place'],
      [2, 'a start far from the town'],
    ]);

    const [answered, nothingFits, refused] = run.entries;
    expect(answered?.response?.answer.outcome).toBe('options');
    expect(answered?.timings).toEqual(
      requests.stored.find((one) => one.requestId === answered?.response?.requestId)?.timings,
    );
    expect(nothingFits?.response?.answer.outcome).toBe('infeasible');
    expect(nothingFits?.timings).not.toBeNull();
    expect(refused).toMatchObject({
      response: null,
      errorCode: 'planning.outside-any-city',
      timings: null,
    });
  });

  it('gives each option of each request its measures, counted from what was stored', async () => {
    const { runs } = stage();

    const run = await runs.record('three', threeRequests);

    const [answered, nothingFits, refused] = run.entries;
    const answer = answered?.response?.answer;
    if (answer?.outcome !== 'options') throw new Error('the first request has options');
    // One per option offered, in their order; a hand count of the stops of each.
    expect(answered?.measures.map((one) => [one.optionNumber, one.stopCount])).toEqual(
      answer.routes.map(({ route }) => [
        route.optionNumber,
        route.stops.filter((stop) => stop.type === 'place').length,
      ]),
    );
    for (const [index, { route }] of answer.routes.entries()) {
      expect(answered?.measures[index]?.timeUsedPercent).toBe(
        Math.round(((route.finishAt - route.startAt) * 100) / 2400),
      );
    }
    expect(nothingFits?.measures).toEqual([]);
    expect(refused?.measures).toEqual([]);
    // Read again later, the run has the same measures: they are counted, never kept.
    expect(await runs.run(run.runId)).toEqual(run);
  });

  it('sends each request as the file states it, at the instant it names', async () => {
    const { runs, requests } = stage();

    const run = await runs.record('three', threeRequests);

    const [first] = run.entries;
    expect(first?.request).toEqual(routeRequest());
    expect(first?.response?.startAt).toBe(TUESDAY_MORNING);
    // The answered ones are stored as any Route request is; the refused one is not.
    expect(requests.stored.map((one) => one.request)).toEqual([
      routeRequest(),
      routeRequest({ durationSeconds: 300 }),
    ]);
  });

  it('sends the requests one after another, never together', async () => {
    let planning = 0;
    let most = 0;
    const { runs } = stage({
      plan: async (problem) => {
        planning += 1;
        most = Math.max(most, planning);
        try {
          return await pool.plan(problem);
        } finally {
          planning -= 1;
        }
      },
    });

    await runs.record('three', threeRequests);

    expect(most).toBe(1);
  });

  it('counts against no limit: a job is no caller over the network', async () => {
    const { runs, costly } = stage();

    await runs.record('three', threeRequests);

    expect(costly.calls).toEqual([]);
  });

  it('gives the same answers twice for the same file (NFR-2)', async () => {
    const { runs } = stage();

    const first = await runs.record('three', threeRequests);
    const second = await runs.record('three', threeRequests);

    const answers = (run: RouteRun) =>
      run.entries.map((entry) => [entry.errorCode, entry.response?.answer, entry.response?.places]);
    expect(second.runId).not.toBe(first.runId);
    expect(JSON.stringify(answers(second))).toBe(JSON.stringify(answers(first)));
  });

  it('lists the runs the latest first, and reads one back by its identifier', async () => {
    const { runs } = stage();
    const first = await runs.record('three', threeRequests);
    const second = await runs.record('one', fileOf(['along the street', routeRequest()]));

    const listed = await runs.runs();

    expect(listed.runs.map((run) => [run.runId, run.name, run.requestCount])).toEqual([
      [second.runId, 'one', 1],
      [first.runId, 'three', 3],
    ]);
    expect(await runs.run(first.runId)).toEqual(first);
    expect(await runs.run('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('sends nothing and keeps nothing when the city has no published version', async () => {
    const { runs, places, requests, store } = stage();
    places.published = null;

    await expect(runs.record('three', threeRequests)).rejects.toThrow(RouteRunCityError);

    expect(requests.stored).toEqual([]);
    expect(store.runs).toEqual([]);
  });

  it('keeps nothing of a run that fails on something other than a refusal', async () => {
    const { runs, store } = stage({
      plan: () => Promise.reject(new Error('The pool broke.')),
    });

    await expect(
      runs.record(
        'two',
        fileOf(
          ['along the street', routeRequest()],
          ['further along', routeRequest({ finish: { kind: 'point', ...onTheStreet(600) } })],
        ),
      ),
    ).rejects.toThrow('The pool broke.');

    expect(store.runs).toEqual([]);
  });
});

describe('a benchmark of Route requests (S1.1-12)', () => {
  const along = fileOf(
    ['along the street', routeRequest()],
    [
      'a start far from the town',
      routeRequest({ start: { kind: 'point', latitude: 40, longitude: 40 } }),
    ],
  );

  it('sends the requests of the file and those made from them, each as many times as asked', async () => {
    const { runs, requests, store } = stage();

    const bench = await runs.bench('along', along, { generated: 4, seed: 1, repetitions: 3 });

    expect(bench).toMatchObject({ name: 'along', cityId: TOWN_ID, repetitions: 3 });
    expect(bench.entries.map(({ position, generated }) => [position, generated])).toEqual([
      [0, false],
      [1, false],
      [2, true],
      [3, true],
      [4, true],
      [5, true],
    ]);
    for (const entry of bench.entries) {
      expect(entry.millis).toHaveLength(3);
      expect(entry.distinctAnswers).toBe(1);
    }
    expect(bench.entries[0]).toMatchObject({ outcome: 'options', errorCode: null });
    expect(bench.entries[0]?.optionCount).toBeGreaterThan(0);
    expect(bench.entries[1]).toMatchObject({
      outcome: 'refused',
      optionCount: 0,
      errorCode: 'planning.outside-any-city',
    });
    // Each answer is stored as a request of a run is; no run is kept.
    expect(requests.stored.length).toBeGreaterThanOrEqual(3);
    expect(store.runs).toEqual([]);
  });

  it('sends every request once before any again', async () => {
    const { runs, requests } = stage();
    const two = fileOf(
      ['forty minutes', routeRequest()],
      ['half an hour', routeRequest({ durationSeconds: 1800 })],
    );

    await runs.bench('two', two, { generated: 0, seed: 1, repetitions: 2 });

    expect(requests.stored.map(({ request }) => request.durationSeconds)).toEqual([
      2400, 1800, 2400, 1800,
    ]);
  });

  it('counts the answers of a request that differ from one repetition to the next', async () => {
    // The second time the first option is planned, it reaches the finish a second later.
    let firstOptions = 0;
    const { runs } = stage({
      plan: async (problem) => {
        if (problem.optionNumber === 0) firstOptions += 1;
        const checked = await pool.plan(problem);
        if (firstOptions < 2 || problem.optionNumber !== 0) return checked;
        if (checked.answer.outcome !== 'route') return checked;
        const route = checked.answer.route;
        return {
          ...checked,
          answer: { ...checked.answer, route: { ...route, finishAt: route.finishAt + 1 } },
        };
      },
    });

    const bench = await runs.bench('one', fileOf(['along the street', routeRequest()]), {
      generated: 0,
      seed: 1,
      repetitions: 2,
    });

    expect(bench.entries[0]?.distinctAnswers).toBe(2);
  });

  it('sends nothing when the city has no published version', async () => {
    const { runs, places, requests } = stage();
    places.published = null;

    await expect(
      runs.bench('along', along, { generated: 2, seed: 1, repetitions: 1 }),
    ).rejects.toThrow(RouteRunCityError);
    expect(requests.stored).toEqual([]);
  });
});

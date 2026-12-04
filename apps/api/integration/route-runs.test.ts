import {
  CLIENT_VERSION_HEADER,
  type RouteRun,
  routeRunEndpoint,
  routeRunListSchema,
  routeRunSchema,
  routeRunsEndpoint,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PublishedCity } from '../src/modules/places/index.ts';
import { ROUTE_RUNS_API, type RouteRunsApi } from '../src/modules/planning/index.ts';
import type { RouteRunFile } from '../src/modules/planning/internal/runs/run-file.ts';
import {
  type FixedTown,
  publishFixedTown,
  type RunningPlanning,
  townRequest,
  TUESDAY_MORNING,
} from './planning-fixed-town.ts';

/**
 * A run of Route requests over the published version of the fixed town,
 * against the Postgres and the object storage of the compose environment
 * (S1.1-10): sent through the planning module, kept in the base with its
 * answers and timings, and read back the same through the endpoints of the
 * service page.
 */
let fixed: FixedTown;
let api: RunningPlanning;
let town: PublishedCity;

beforeAll(async () => {
  fixed = await publishFixedTown();
  town = fixed.town;
  api = await fixed.start({ config: { serviceEndpoints: true } });
}, 300_000);

afterAll(async () => {
  await fixed.close();
});

const CLIENT = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };

/** A file of requests written from the town's own data: the town is never named here. */
function fileOfTheTown(): RouteRunFile {
  const leavesAt = new Date(TUESDAY_MORNING * 1000).toISOString();
  const asked = (change: Parameters<typeof townRequest>[1] = {}) => {
    const { cityId: _cityId, when: _when, ...request } = townRequest(town, change);
    return request;
  };
  return {
    cityId: town.manifest.cityId,
    requests: [
      {
        label: 'three hours from the lodging and back',
        leavesAt,
        request: asked(),
      },
      {
        label: 'five minutes',
        leavesAt,
        request: asked({ durationSeconds: 300 }),
      },
      {
        label: 'a start outside every city',
        leavesAt,
        request: asked({
          start: { kind: 'point', latitude: 40, longitude: 40 },
        }),
      },
    ],
  };
}

async function read<T>(path: string, schema: { parse: (value: unknown) => T }): Promise<T> {
  const response = await fetch(`${api.baseUrl}${path}`, { headers: CLIENT });
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

describe('a run of Route requests in the fixed town', () => {
  let recorded: RouteRun;

  it('is sent through the planning module and kept, each request with its answer', async () => {
    recorded = await api.app.get<RouteRunsApi>(ROUTE_RUNS_API).record('a-run', fileOfTheTown());

    expect(recorded.cityId).toBe(town.manifest.cityId);
    expect(
      recorded.entries.map((entry) => [
        entry.position,
        entry.response?.answer.outcome ?? entry.errorCode,
      ]),
    ).toEqual([
      [0, 'options'],
      [1, 'infeasible'],
      [2, 'planning.outside-any-city'],
    ]);
    // The timings of what was planned: preparing and planning are each part of the whole.
    for (const entry of recorded.entries.slice(0, 2)) {
      const timings = entry.timings;
      if (timings === null) throw new Error('an answered request has its timings');
      expect(timings.prepareMillis + timings.planMillis).toBeLessThanOrEqual(timings.totalMillis);
    }
    expect(recorded.entries[2]?.timings).toBeNull();
    // The measures of each option, as a count of the stored answer by hand gives them (S1.1-11).
    const [threeHours, fiveMinutes, refused] = recorded.entries;
    const answer = threeHours?.response?.answer;
    if (threeHours === undefined || answer?.outcome !== 'options') {
      throw new Error('three hours have options');
    }
    expect(threeHours.measures).toEqual(
      answer.routes.map(({ route }): unknown =>
        expect.objectContaining({
          optionNumber: route.optionNumber,
          stopCount: route.stops.filter((stop) => stop.type === 'place').length,
          timeUsedPercent: Math.round(
            ((route.finishAt - route.startAt) * 100) / threeHours.request.durationSeconds,
          ),
        }),
      ),
    );
    expect(fiveMinutes?.measures).toEqual([]);
    expect(refused?.measures).toEqual([]);
    expect(recorded.entries[0]?.request.when).toEqual({
      kind: 'at',
      startAt: TUESDAY_MORNING,
    });

    const { rows } = await fixed.database.query<{
      runs: string;
      entries: string;
      linked: string;
    }>(
      `select (select count(*) from planning.route_run) as runs,
              (select count(*) from planning.route_run_entry) as entries,
              (select count(*) from planning.route_run_entry where request_id is not null) as linked`,
    );
    expect(rows[0]).toEqual({ runs: '1', entries: '3', linked: '2' });
  });

  it('is read back the same through the endpoints of the service page', async () => {
    const listed = await read(routeRunsEndpoint.path, routeRunListSchema);
    const { entries: _entries, ...summary } = recorded;
    expect(listed.runs).toEqual([summary]);

    const again = await read(
      routeRunEndpoint.path.replace(':runId', recorded.runId),
      routeRunSchema,
    );
    expect(again).toEqual(recorded);
  });

  it('reads the file of the fixed town in data/route-runs by its name', async () => {
    const run = await api.app.get<RouteRunsApi>(ROUTE_RUNS_API).recordFile('fixed-town');

    expect(run.cityId).toBe(town.manifest.cityId);
    expect(run.entries.length).toBeGreaterThan(0);
    expect(run.entries[0]?.response?.answer.outcome).toBe('options');
    const listed = await read(routeRunsEndpoint.path, routeRunListSchema);
    expect(listed.runs.map((one) => one.runId)).toEqual([run.runId, recorded.runId]);
  });
});

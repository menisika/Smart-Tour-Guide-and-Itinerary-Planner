import {
  routeRunSchema,
  type MeasuredRouteRunEntry,
  type RouteOptionMeasures,
  type RouteRequest,
  type RouteResponse,
  type RouteRun,
  type RouteRunList,
  type RouteRunSummary,
} from '@promenade/contracts';

import type { ApiAnswer } from '../../../api/endpoint';
import {
  classicRoute,
  cityList,
  inTown,
  ok,
  otherRoute,
  outOfTown,
  response,
  START_AT,
  town,
  townMap,
} from '../../request/testing/answers';
import type { RunsApi } from '../runs-api';

/**
 * Stored runs of Route requests for the tests of the service page: requests
 * in the invented town of the request screen's tests, answered with its
 * Routes, and a double of the API that hands them out. Every run is held to
 * the schema of `contracts`, so that a test never passes on a run the server
 * could not keep.
 */

const HOUR = 3600;

const request = (more: Partial<RouteRequest> = {}): RouteRequest => ({
  cityId: town.cityId,
  travelMode: 'foot',
  members: [
    {
      memberId: 'member-1',
      interests: [
        { themeId: 'nature', attitude: 'like' },
        { themeId: 'nightlife', attitude: 'dislike' },
      ],
      dealbreakers: ['no-stairs'],
      pace: 'relaxed',
    },
  ],
  start: { kind: 'point', longitude: inTown[0], latitude: inTown[1] },
  finish: { kind: 'point', longitude: inTown[0], latitude: inTown[1] },
  when: { kind: 'at', startAt: START_AT },
  durationSeconds: 3 * HOUR,
  goInside: true,
  unusualPercent: 30,
  excludeUnknownHours: false,
  pinnedPlaceIds: [],
  requestedKindIds: [],
  break: 'auto',
  optionNumber: 0,
  ...more,
});

const answered = (
  position: number,
  label: string,
  asked: RouteRequest,
  answer: RouteResponse,
  planMillis: number,
  measures: readonly RouteOptionMeasures[] = [],
): MeasuredRouteRunEntry => ({
  position,
  label,
  request: asked,
  response: answer,
  errorCode: null,
  timings: { prepareMillis: 140, planMillis, totalMillis: 140 + planMillis + 12 },
  measures: [...measures],
});

const refusedEntry = (
  position: number,
  label: string,
  asked: RouteRequest,
): MeasuredRouteRunEntry => ({
  position,
  label,
  request: asked,
  response: null,
  errorCode: 'planning.outside-any-city',
  timings: null,
  measures: [],
});

/**
 * The measures the server gives the Routes of these runs, counted by hand
 * from them, for three hours asked for. The classic option: 150 minutes,
 * three Places — the garden outside, the museum and the theatre inside — and
 * a Break, the garden and the museum also in the other options. Another
 * option: 120 minutes, the museum inside and the garden, both in the classic
 * one when it is offered too.
 */
export const MEASURES = {
  classic: {
    optionNumber: 0,
    timeUsedPercent: 83,
    stopCount: 3,
    stopsPerHourTenths: 12,
    insidePercent: 67,
    repeatedPercent: 67,
  },
  other: (optionNumber: number, beside: boolean): RouteOptionMeasures => ({
    optionNumber,
    timeUsedPercent: 67,
    stopCount: 2,
    stopsPerHourTenths: 10,
    insidePercent: 50,
    repeatedPercent: beside ? 100 : 0,
  }),
} as const;

export const LABELS = {
  options: 'Three hours from the square, nature liked',
  infeasible: 'Five minutes and far away',
  refused: 'A start outside every town',
} as const;

const nothingFits = response({
  outcome: 'infeasible',
  reason: 'budget-below-travel',
  relaxations: [{ relax: 'time-budget', addSeconds: 25 * 60 }],
});

/** The latest run: Routes offered, then nothing fits, then a refusal. */
export const latestRun: RouteRun = routeRunSchema.parse({
  runId: '7d0e2b1c-41a9-4c2e-9d3f-6a1b2c3d4e5f',
  name: 'town-run',
  cityId: town.cityId,
  startedAt: START_AT + 30 * 24 * HOUR,
  finishedAt: START_AT + 30 * 24 * HOUR + 7,
  requestCount: 3,
  entries: [
    answered(
      0,
      LABELS.options,
      request(),
      response({
        outcome: 'options',
        routes: [classicRoute(0), otherRoute(1, 'unusual'), otherRoute(2, 'relaxed')],
      }),
      1840,
      [MEASURES.classic, MEASURES.other(1, true), MEASURES.other(2, true)],
    ),
    answered(1, LABELS.infeasible, request({ durationSeconds: 300 }), nothingFits, 35),
    refusedEntry(
      2,
      LABELS.refused,
      request({ start: { kind: 'point', longitude: outOfTown[0], latitude: outOfTown[1] } }),
    ),
  ],
});

/**
 * An earlier run of the same requests: the first answered with one Route
 * of another character, and the second asked otherwise.
 */
export const earlierRun: RouteRun = routeRunSchema.parse({
  ...latestRun,
  runId: '1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b',
  startedAt: START_AT + 29 * 24 * HOUR,
  finishedAt: START_AT + 29 * 24 * HOUR + 9,
  entries: [
    answered(
      0,
      LABELS.options,
      request(),
      response({ outcome: 'options', routes: [otherRoute(0, 'unusual')] }),
      2310,
      [MEASURES.other(0, false)],
    ),
    answered(1, LABELS.infeasible, request({ durationSeconds: 600 }), nothingFits, 40),
    latestRun.entries[2],
  ],
});

/** A run of other requests: it is never offered for comparison with the two above. */
export const otherRun: RouteRun = routeRunSchema.parse({
  ...latestRun,
  runId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  name: 'other-run',
  startedAt: START_AT + 28 * 24 * HOUR,
  finishedAt: START_AT + 28 * 24 * HOUR + 3,
  requestCount: 1,
  entries: [latestRun.entries[0]],
});

const summaryOf = ({ entries: _entries, ...summary }: RouteRun): RouteRunSummary => summary;

export const runList: RouteRunList = { runs: [latestRun, earlierRun, otherRun].map(summaryOf) };

export interface RunsDouble extends RunsApi {
  /** Every run asked for, by its identifier, in order. */
  readonly asked: string[];
}

/** A double of the API of runs: the list and the runs above, or whatever a test says instead. */
export function runsDouble(
  list: () => ApiAnswer<RouteRunList> = () => ok(runList),
  runs: readonly RouteRun[] = [latestRun, earlierRun, otherRun],
): RunsDouble {
  const asked: string[] = [];
  return {
    asked,
    runs: () => Promise.resolve(list()),
    run: (runId) => {
      asked.push(runId);
      const found = runs.find((run) => run.runId === runId);
      return Promise.resolve(
        found === undefined
          ? { kind: 'refused', code: 'planning.run-unknown', retryAfterSeconds: null }
          : ok(found),
      );
    },
    cities: () => Promise.resolve(ok(cityList)),
    cityMap: () => Promise.resolve(ok(townMap)),
  };
}

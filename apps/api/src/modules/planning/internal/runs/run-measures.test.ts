import {
  type OfferedRoute,
  type PlaceExperience,
  type RouteCharacter,
  type RouteOptionMeasures,
  routeOptionMeasuresSchema,
  type RouteRequestAnswer,
  type RouteResponse,
  routeResponseSchema,
  type RouteRunEntry,
  type RouteStop,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { routeRequest } from '../testing/requests.ts';
import { TOWN_ID, TUESDAY_MORNING } from '../testing/town.ts';
import { measuredEntry, measuredRun, optionMeasures } from './run-measures.ts';

/**
 * Answers written by hand in the town of the tests, and their measures
 * counted by hand: each number below is worked out in the comment above it,
 * never by the code under test.
 */

const MINUTE = 60;
const T = TUESDAY_MORNING;

/** How the Places of the town are seen: the gallery is visited inside, the rest from outside. */
const EXPERIENCE: Readonly<Record<string, PlaceExperience>> = {
  gallery: 'inside',
  fountain: 'outside',
  oak: 'outside',
  'far-tower': 'outside',
  apart: 'outside',
  cafe: 'inside',
};

const stop = (placeId: string, afterMinutes: number): RouteStop => ({
  type: 'place',
  placeId,
  arriveAt: T + afterMinutes * MINUTE,
  visitStartAt: T + afterMinutes * MINUTE,
  departAt: T + (afterMinutes + 10) * MINUTE,
  warnings: [],
  why: [{ feature: 'on-the-way' }],
});

const pause = (afterMinutes: number): RouteStop => ({
  type: 'break',
  breakId: 'break-cafe',
  arriveAt: T + afterMinutes * MINUTE,
  visitStartAt: T + afterMinutes * MINUTE,
  departAt: T + (afterMinutes + 20) * MINUTE,
});

function option(
  optionNumber: number,
  character: RouteCharacter,
  minutes: number,
  stops: readonly RouteStop[],
): OfferedRoute {
  const legs = stops.length + 1;
  return {
    route: {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber,
      character,
      startAt: T,
      stops,
      legs: Array.from({ length: legs }, () => ({ travelSeconds: 60 })),
      finishAt: T + minutes * MINUTE,
    },
    legLines: Array.from({ length: legs }, () => [
      [2, 1],
      [2.0009, 1],
    ]),
  };
}

/** An answer held to the schema of `contracts`, naming every Place its Routes stop at. */
function answer(outcome: RouteRequestAnswer): RouteResponse {
  const routes = outcome.outcome === 'options' ? outcome.routes : [];
  const named = new Set(
    routes.flatMap(({ route }) =>
      route.stops.flatMap((one) => (one.type === 'place' ? [one.placeId] : ['cafe'])),
    ),
  );
  return routeResponseSchema.parse({
    requestId: '0d7e6a9b-3c2f-4e81-b5a4-6f9c8d7e1a20',
    versions: {
      cityVersion: { cityId: TOWN_ID, versionId: 'town-1' },
      scoreVersions: ['fallback-1'],
      plannerConfigId: 'planner-2',
    },
    startAt: T,
    checkedAt: T - 60,
    answer: outcome,
    places: [...named].sort().map((placeId) => ({
      placeId,
      kindId: placeId === 'cafe' ? 'venue' : 'sight',
      role: placeId === 'cafe' ? 'near-route' : 'stop',
      experience: EXPERIENCE[placeId] ?? 'outside',
      status: 'open',
      location: { latitude: 1, longitude: 2 },
      names: [{ locale: 'en', name: `The ${placeId}` }],
    })),
    breaks: named.has('cafe') ? [{ breakId: 'break-cafe', placeId: 'cafe' }] : [],
  });
}

/** Three hours asked for, answered with three options. */
const THREE_HOURS = routeRequest({ durationSeconds: 3 * 60 * MINUTE });
const threeOptions = answer({
  outcome: 'options',
  routes: [
    // The gallery (inside), the fountain, a Break, the oak and the far tower, in 150 minutes.
    option(0, 'classic', 150, [
      stop('gallery', 10),
      stop('fountain', 30),
      pause(50),
      stop('oak', 80),
      stop('far-tower', 110),
    ]),
    // The oak, the gallery (inside) and the Place apart, in 90 minutes.
    option(1, 'unusual', 90, [stop('oak', 10), stop('gallery', 40), stop('apart', 70)]),
    // A Break and nothing else, in an hour.
    option(2, 'relaxed', 60, [pause(20)]),
  ],
});

describe('the measures of the options of an answer', () => {
  it('are what a hand count gives, option by option', () => {
    const measures = optionMeasures(THREE_HOURS, threeOptions);

    expect(measures).toEqual<RouteOptionMeasures[]>([
      {
        optionNumber: 0,
        // 150 of 180 minutes: 83.3 %.
        timeUsedPercent: 83,
        // Four Places; the Break is no stop.
        stopCount: 4,
        // Four stops in two and a half hours: 1.6 an hour.
        stopsPerHourTenths: 16,
        // The gallery of four: 25 %.
        insidePercent: 25,
        // The gallery and the oak are in option 1 too: two of four.
        repeatedPercent: 50,
      },
      {
        optionNumber: 1,
        // 90 of 180 minutes.
        timeUsedPercent: 50,
        stopCount: 3,
        // Three stops in an hour and a half: 2 an hour.
        stopsPerHourTenths: 20,
        // The gallery of three: 33.3 %.
        insidePercent: 33,
        // The oak and the gallery are in option 0: two of three, 66.7 %.
        repeatedPercent: 67,
      },
      {
        optionNumber: 2,
        // 60 of 180 minutes: 33.3 %.
        timeUsedPercent: 33,
        stopCount: 0,
        stopsPerHourTenths: 0,
        insidePercent: 0,
        repeatedPercent: 0,
      },
    ]);
    for (const one of measures) expect(routeOptionMeasuresSchema.parse(one)).toEqual(one);
  });

  it('count an option alone in its answer as repeating nothing', () => {
    const another = answer({
      outcome: 'options',
      routes: [option(3, 'unusual', 90, [stop('oak', 10), stop('gallery', 40)])],
    });

    expect(optionMeasures(THREE_HOURS, another)).toEqual([
      {
        optionNumber: 3,
        timeUsedPercent: 50,
        stopCount: 2,
        // Two stops in an hour and a half: 1.33 an hour.
        stopsPerHourTenths: 13,
        insidePercent: 50,
        repeatedPercent: 0,
      },
    ]);
  });

  it('round a half up, and count an option that outlasts the time asked for above 100 %', () => {
    // 41 minutes asked for: 82 minutes is 200 %; eight stops in 82 minutes are 5.85… an hour.
    const short = routeRequest({ durationSeconds: 41 * MINUTE });
    const busy = answer({
      outcome: 'options',
      routes: [
        option(
          0,
          'classic',
          82,
          ['gallery', 'fountain', 'oak', 'far-tower', 'apart', 'gallery-2', 'oak-2', 'tower-2'].map(
            (placeId, index) => stop(placeId, index * 10),
          ),
        ),
      ],
    });
    // Eight Places in 80 minutes of a 160-minute request: exactly half, and 6 an hour.
    const halved = answer({
      outcome: 'options',
      routes: [
        option(
          0,
          'classic',
          80,
          ['gallery', 'fountain', 'oak', 'far-tower', 'apart', 'gallery-2', 'oak-2', 'tower-2'].map(
            (placeId, index) => stop(placeId, index * 10),
          ),
        ),
      ],
    });

    expect(optionMeasures(short, busy)[0]).toMatchObject({
      timeUsedPercent: 200,
      stopsPerHourTenths: 59,
      // The gallery of eight: 12.5 %, rounded up.
      insidePercent: 13,
    });
    expect(
      optionMeasures(routeRequest({ durationSeconds: 160 * MINUTE }), halved)[0],
    ).toMatchObject({ timeUsedPercent: 50, stopsPerHourTenths: 60 });
  });

  it('are none for an answer with no option, and for a refusal', () => {
    const nothingFits = answer({
      outcome: 'infeasible',
      reason: 'budget-below-travel',
      relaxations: [],
    });
    const noFurther = answer({ outcome: 'no-further-option' });

    expect(optionMeasures(THREE_HOURS, nothingFits)).toEqual([]);
    expect(optionMeasures(THREE_HOURS, noFurther)).toEqual([]);
    expect(optionMeasures(THREE_HOURS, null)).toEqual([]);
  });
});

describe('a stored run with its measures', () => {
  const entry = (position: number, response: RouteResponse | null): RouteRunEntry => ({
    position,
    label: `request ${position}`,
    request: THREE_HOURS,
    response,
    errorCode: response === null ? 'planning.outside-any-city' : null,
    timings: response === null ? null : { prepareMillis: 3, planMillis: 40, totalMillis: 45 },
  });

  it('gives each request, as it was stored, the measures of its options', () => {
    const stored = [entry(0, threeOptions), entry(1, null)];

    const run = measuredRun({
      runId: '4b0c5e2a-6f1d-4c3e-9a57-2d8e1f0b7c64',
      name: 'a-run',
      cityId: TOWN_ID,
      startedAt: T - 60,
      finishedAt: T - 50,
      requestCount: 2,
      entries: stored,
    });

    expect(run.entries).toEqual([
      { ...stored[0], measures: optionMeasures(THREE_HOURS, threeOptions) },
      { ...stored[1], measures: [] },
    ]);
    expect(run.entries[0]?.measures.map((one) => one.optionNumber)).toEqual([0, 1, 2]);
    expect(measuredEntry(entry(1, null))).toEqual({ ...entry(1, null), measures: [] });
  });
});

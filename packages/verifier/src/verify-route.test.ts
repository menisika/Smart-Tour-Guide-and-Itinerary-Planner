import {
  candidateNode,
  type Dealbreaker,
  dealbreakerFlags,
  dealbreakers,
  FINISH_NODE,
  type PlannedRoute,
  type PlanningProblem,
  planningProblemSchema,
  type RouteViolation,
  type RouteViolationCode,
  routeViolationCodes,
  routeViolationSchema,
} from '@promenade/contracts';
import { plannedRouteArbitrary, planningProblemArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  breakOption,
  LEG,
  member,
  place,
  problemOf,
  routeThrough,
  START_AT,
  travelWithoutPath,
  VISIT,
  violation,
} from './testing/fixtures.ts';
import { verifyRoute } from './verify-route.ts';

const HOURS_ALL_DAY = {
  confidence: 'known' as const,
  intervals: [{ opensAt: START_AT - 3600, closesAt: START_AT + 24 * 3600 }],
};

// ── Every code of the contract, produced and not produced ───────────────────

interface Case {
  readonly problem: PlanningProblem;
  readonly route: PlannedRoute;
}

interface CodeCases {
  /** A Route that breaks exactly this, and what the verifier says about it. */
  readonly breaks: Case & { readonly expected: readonly RouteViolation[] };
  /** The nearest Route that does not, which the verifier accepts. */
  readonly keeps: Case;
}

const twoPlaces = [place('place-a'), place('place-b')];

/** There is no way from the second Place back to the first. */
const oneWayStreet = problemOf(twoPlaces, {
  seconds: travelWithoutPath(2, { from: candidateNode(1), to: candidateNode(0) }),
});

const withInsidePlace = (overrides: Parameters<typeof problemOf>[1] = {}) =>
  problemOf([place('place-a', { experience: 'inside' })], overrides);

const casesByCode: Record<RouteViolationCode, CodeCases> = {
  'unknown-stop': {
    breaks: {
      problem: problemOf(twoPlaces),
      route: routeThrough([{ placeId: 'place-nowhere' }]),
      expected: [violation('unknown-stop', { stopIndex: 0, candidateId: 'place-nowhere' })],
    },
    keeps: { problem: problemOf(twoPlaces), route: routeThrough([{ placeId: 'place-a' }]) },
  },
  'duplicate-stop': {
    breaks: {
      problem: problemOf(twoPlaces),
      // Staying where the Party already stands takes no time.
      route: {
        ...routeThrough([{ placeId: 'place-a' }, { placeId: 'place-a' }]),
        stops: [
          ...routeThrough([{ placeId: 'place-a' }]).stops,
          {
            type: 'place',
            placeId: 'place-a',
            arriveAt: START_AT + 900,
            visitStartAt: START_AT + 900,
            departAt: START_AT + 1500,
            warnings: [],
            why: [],
          },
        ],
        legs: [{ travelSeconds: LEG }, { travelSeconds: 0 }, { travelSeconds: LEG }],
        finishAt: START_AT + 1800,
      },
      expected: [violation('duplicate-stop', { stopIndex: 1, candidateId: 'place-a' })],
    },
    keeps: {
      problem: problemOf(twoPlaces),
      route: routeThrough([{ placeId: 'place-a' }, { placeId: 'place-b' }]),
    },
  },
  'no-path': {
    breaks: {
      problem: oneWayStreet,
      route: routeThrough([{ placeId: 'place-b' }, { placeId: 'place-a' }]),
      expected: [violation('no-path', { stopIndex: 1, candidateId: 'place-a' })],
    },
    keeps: {
      problem: oneWayStreet,
      route: routeThrough([{ placeId: 'place-a' }, { placeId: 'place-b' }]),
    },
  },
  'leg-time-mismatch': {
    breaks: {
      problem: problemOf(twoPlaces),
      // The first leg is stated a minute short, and every time follows from it.
      route: {
        ...routeThrough([{ placeId: 'place-a' }], { startAt: START_AT - 60 }),
        startAt: START_AT,
        legs: [{ travelSeconds: LEG - 60 }, { travelSeconds: LEG }],
      },
      expected: [
        violation('leg-time-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 60 }),
      ],
    },
    keeps: { problem: problemOf(twoPlaces), route: routeThrough([{ placeId: 'place-a' }]) },
  },
  'visit-time-mismatch': {
    breaks: {
      problem: problemOf([place('place-a', { visitSeconds: VISIT + 150 })]),
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [
        violation('visit-time-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 150 }),
      ],
    },
    keeps: {
      problem: problemOf([place('place-a')]),
      route: routeThrough([{ placeId: 'place-a' }]),
    },
  },
  'schedule-mismatch': {
    breaks: {
      problem: problemOf(twoPlaces),
      route: { ...routeThrough([{ placeId: 'place-a' }]), finishAt: START_AT + 1000 },
      expected: [violation('schedule-mismatch', { seconds: 200 })],
    },
    keeps: { problem: problemOf(twoPlaces), route: routeThrough([{ placeId: 'place-a' }]) },
  },
  'travel-mode-mismatch': {
    breaks: {
      problem: problemOf(twoPlaces),
      route: routeThrough([{ placeId: 'place-a' }], { travelMode: 'car' }),
      expected: [violation('travel-mode-mismatch')],
    },
    keeps: {
      problem: problemOf(twoPlaces),
      route: routeThrough([{ placeId: 'place-a' }], { travelMode: 'foot' }),
    },
  },
  'over-time-budget': {
    breaks: {
      // Two stops end 2100 seconds after the start; 1800 less 300 are allowed.
      problem: problemOf(twoPlaces, { timeBudgetSeconds: 1800, bufferSeconds: 300 }),
      route: routeThrough([{ placeId: 'place-a' }, { placeId: 'place-b' }]),
      expected: [violation('over-time-budget', { seconds: 600 })],
    },
    keeps: {
      // One stop ends 1200 seconds after the start: exactly on the limit.
      problem: problemOf(twoPlaces, { timeBudgetSeconds: 1500, bufferSeconds: 300 }),
      route: routeThrough([{ placeId: 'place-a' }]),
    },
  },
  'outside-opening-hours': {
    breaks: {
      problem: problemOf([
        place('place-a', {
          hours: {
            confidence: 'known',
            intervals: [{ opensAt: START_AT + 500, closesAt: START_AT + 5000 }],
          },
        }),
      ]),
      // The Party arrives after 300 seconds and goes straight in.
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [
        violation('outside-opening-hours', { stopIndex: 0, candidateId: 'place-a', seconds: 200 }),
      ],
    },
    keeps: {
      problem: problemOf([
        place('place-a', {
          hours: {
            confidence: 'known',
            intervals: [{ opensAt: START_AT + 500, closesAt: START_AT + 5000 }],
          },
        }),
      ]),
      // The same arrival, and a wait until the Place opens.
      route: routeThrough([{ placeId: 'place-a', waitSeconds: 200 }]),
    },
  },
  dealbreaker: {
    breaks: {
      problem: problemOf([place('place-a', { flags: { alcohol: true } })], {
        party: { members: [member('member-1', { dealbreakers: ['no-alcohol'] })] },
      }),
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [
        violation('dealbreaker', {
          stopIndex: 0,
          candidateId: 'place-a',
          dealbreaker: 'no-alcohol',
        }),
      ],
    },
    keeps: {
      // The same Place for a Party in which nobody minds.
      problem: problemOf([place('place-a', { flags: { alcohol: true } })], {
        party: { members: [member('member-1', { dealbreakers: ['no-religious'] })] },
      }),
      route: routeThrough([{ placeId: 'place-a' }]),
    },
  },
  'inside-not-allowed': {
    breaks: {
      problem: withInsidePlace({ allowInside: false }),
      route: routeThrough([{ placeId: 'place-a', warnings: ['unknown-hours'] }]),
      expected: [violation('inside-not-allowed', { stopIndex: 0, candidateId: 'place-a' })],
    },
    keeps: {
      problem: withInsidePlace({ allowInside: true }),
      route: routeThrough([{ placeId: 'place-a', warnings: ['unknown-hours'] }]),
    },
  },
  'pinned-place-missing': {
    breaks: {
      problem: problemOf(twoPlaces, { pinnedPlaceIds: ['place-b'] }),
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [violation('pinned-place-missing', { candidateId: 'place-b' })],
    },
    keeps: {
      problem: problemOf(twoPlaces, { pinnedPlaceIds: ['place-b'] }),
      route: routeThrough([{ placeId: 'place-a' }, { placeId: 'place-b' }]),
    },
  },
  'break-missing': {
    breaks: {
      problem: problemOf([place('place-a'), breakOption('break-a')], {
        break: { required: true },
      }),
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [violation('break-missing')],
    },
    keeps: {
      problem: problemOf([place('place-a'), breakOption('break-a')], {
        break: { required: true },
      }),
      route: routeThrough([{ placeId: 'place-a' }, { breakId: 'break-a' }]),
    },
  },
  'permanently-closed': {
    breaks: {
      problem: problemOf([place('place-a', { status: 'permanently-closed' })]),
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [violation('permanently-closed', { stopIndex: 0, candidateId: 'place-a' })],
    },
    keeps: {
      problem: problemOf([place('place-a', { status: 'open' })]),
      route: routeThrough([{ placeId: 'place-a' }]),
    },
  },
  'temporarily-closed-inside': {
    breaks: {
      problem: problemOf([
        place('place-a', {
          experience: 'inside',
          status: 'temporarily-closed',
          hours: HOURS_ALL_DAY,
        }),
      ]),
      route: routeThrough([{ placeId: 'place-a', warnings: ['temporarily-closed'] }]),
      expected: [violation('temporarily-closed-inside', { stopIndex: 0, candidateId: 'place-a' })],
    },
    keeps: {
      // Seen from outside, a temporarily closed Place is a stop with a warning.
      problem: problemOf([
        place('place-a', {
          experience: 'outside',
          status: 'temporarily-closed',
          hours: HOURS_ALL_DAY,
        }),
      ]),
      route: routeThrough([{ placeId: 'place-a', warnings: ['temporarily-closed'] }]),
    },
  },
  'unknown-hours-excluded': {
    breaks: {
      problem: withInsidePlace({ excludeUnknownHours: true }),
      route: routeThrough([{ placeId: 'place-a', warnings: ['unknown-hours'] }]),
      expected: [violation('unknown-hours-excluded', { stopIndex: 0, candidateId: 'place-a' })],
    },
    keeps: {
      // Seen from outside, unknown hours do not concern a Place (ADR-0029, point 8).
      problem: problemOf([place('place-a')], { excludeUnknownHours: true }),
      route: routeThrough([{ placeId: 'place-a' }]),
    },
  },
  'warning-missing': {
    breaks: {
      problem: withInsidePlace(),
      route: routeThrough([{ placeId: 'place-a' }]),
      expected: [violation('warning-missing', { stopIndex: 0, candidateId: 'place-a' })],
    },
    keeps: {
      problem: withInsidePlace(),
      route: routeThrough([{ placeId: 'place-a', warnings: ['unknown-hours'] }]),
    },
  },
};

describe('every violation code of the contract', () => {
  it('has its two cases', () => {
    expect(Object.keys(casesByCode).sort()).toEqual([...routeViolationCodes].sort());
  });

  describe.each(routeViolationCodes)('%s', (code) => {
    const { breaks, keeps } = casesByCode[code];

    it('is reported for a Route that breaks it, and nothing else is', () => {
      expect(breaks.expected.map((item) => item.code)).toContain(code);
      expect(verifyRoute(breaks.problem, breaks.route)).toEqual(breaks.expected);
    });

    it('is not reported for a Route that keeps it', () => {
      expect(verifyRoute(keeps.problem, keeps.route)).toEqual([]);
    });
  });
});

// ── The schedule is recomputed ──────────────────────────────────────────────

/** Start, finish and two Places on one street, a minute apart; the Party walks slowly. */
const slowParty: PlanningProblem = planningProblemSchema.parse({
  ...problemOf(twoPlaces, {
    party: { members: [member('member-1'), member('member-2', { pacePercent: 125 })] },
    timeBudgetSeconds: 3600,
    bufferSeconds: 300,
  }),
  travel: {
    avoidsStairs: false,
    // start, finish, a, b
    seconds: [
      [0, 180, 60, 120],
      [180, 0, 120, 60],
      [60, 120, 0, 60],
      [120, 60, 60, 0],
    ],
  },
});

const stopAt = (placeId: string, arriveAt: number, visitStartAt: number, departAt: number) => ({
  type: 'place' as const,
  placeId,
  arriveAt,
  visitStartAt,
  departAt,
  warnings: [],
  why: [],
});

/** At 125 % a minute of walking takes 75 seconds and a visit of ten minutes takes 750. */
const slowRoute: PlannedRoute = {
  origin: 'planner',
  travelMode: 'foot',
  optionNumber: 0,
  character: 'classic',
  startAt: START_AT,
  stops: [
    stopAt('place-a', START_AT + 75, START_AT + 75, START_AT + 825),
    stopAt('place-b', START_AT + 900, START_AT + 900, START_AT + 1650),
  ],
  legs: [{ travelSeconds: 75 }, { travelSeconds: 75 }, { travelSeconds: 75 }],
  finishAt: START_AT + 1725,
};

describe('the schedule', () => {
  it('is that of the slowest member, for legs and for visits', () => {
    expect(verifyRoute(slowParty, slowRoute)).toEqual([]);
  });

  it('is the walk from the start to the finish when there is no stop', () => {
    const walk = {
      ...slowRoute,
      stops: [],
      legs: [{ travelSeconds: 225 }],
      finishAt: START_AT + 225,
    };

    expect(verifyRoute(slowParty, walk)).toEqual([]);
  });

  it('rounds a time at pace up to a whole second', () => {
    // 125 % of 61 seconds is 76.25: the leg takes 77.
    const problem = planningProblemSchema.parse({
      ...problemOf([], { party: { members: [member('member-1', { pacePercent: 125 })] } }),
      travel: {
        avoidsStairs: false,
        seconds: [
          [0, 61],
          [61, 0],
        ],
      },
    });
    const walk = (seconds: number): PlannedRoute => ({
      ...routeThrough([]),
      legs: [{ travelSeconds: seconds }],
      finishAt: START_AT + seconds,
    });

    expect(verifyRoute(problem, walk(77))).toEqual([]);
    expect(verifyRoute(problem, walk(76))).toEqual([
      violation('leg-time-mismatch', { seconds: 1 }),
    ]);
  });

  it('does not scale a Break by the pace', () => {
    const problem = problemOf([breakOption('break-a')], {
      party: { members: [member('member-1', { pacePercent: 200 })] },
      break: { required: true },
    });
    const route: PlannedRoute = {
      ...routeThrough([]),
      stops: [
        {
          type: 'break',
          breakId: 'break-a',
          arriveAt: START_AT + 600,
          visitStartAt: START_AT + 600,
          departAt: START_AT + 600 + VISIT,
        },
      ],
      legs: [{ travelSeconds: 600 }, { travelSeconds: 600 }],
      finishAt: START_AT + 1200 + VISIT,
    };

    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('catches a planner that forgets the pace on a leg', () => {
    const route: PlannedRoute = {
      ...slowRoute,
      stops: [
        stopAt('place-a', START_AT + 60, START_AT + 60, START_AT + 810),
        stopAt('place-b', START_AT + 885, START_AT + 885, START_AT + 1635),
      ],
      legs: [{ travelSeconds: 60 }, { travelSeconds: 75 }, { travelSeconds: 75 }],
      finishAt: START_AT + 1710,
    };

    expect(verifyRoute(slowParty, route)).toEqual([
      violation('leg-time-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 15 }),
    ]);
  });

  it('catches a planner that shortens a visit', () => {
    const route: PlannedRoute = {
      ...slowRoute,
      stops: [
        stopAt('place-a', START_AT + 75, START_AT + 75, START_AT + 675),
        stopAt('place-b', START_AT + 750, START_AT + 750, START_AT + 1500),
      ],
      finishAt: START_AT + 1575,
    };

    expect(verifyRoute(slowParty, route)).toEqual([
      violation('visit-time-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 150 }),
    ]);
  });

  it('says of the last leg that it has no path, without a stop', () => {
    const problem = problemOf([place('place-a')], {
      seconds: travelWithoutPath(1, { from: candidateNode(0), to: FINISH_NODE }),
    });

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([
      violation('no-path'),
    ]);
  });

  it('refuses a stop that names a Break as a Place', () => {
    const problem = problemOf([place('place-a'), breakOption('break-a')]);

    expect(verifyRoute(problem, routeThrough([{ placeId: 'break-a' }]))).toEqual([
      violation('unknown-stop', { stopIndex: 0, candidateId: 'break-a' }),
    ]);
  });

  it.each<{ defect: string; route: PlannedRoute; expected: readonly RouteViolation[] }>([
    {
      defect: 'leaves at another time than asked',
      route: routeThrough([{ placeId: 'place-a' }], { startAt: START_AT - 1000 }),
      // The times follow from the stated start; the Route is not the one asked for.
      expected: [violation('schedule-mismatch', { seconds: 1000 })],
    },
    {
      defect: 'states an arrival that does not follow from the leg',
      route: {
        ...routeThrough([{ placeId: 'place-a' }]),
        stops: [stopAt('place-a', START_AT + 250, START_AT + 300, START_AT + 900)],
      },
      expected: [
        violation('schedule-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 50 }),
      ],
    },
    {
      defect: 'starts a visit before the Party arrives',
      route: {
        ...routeThrough([{ placeId: 'place-a' }]),
        stops: [stopAt('place-a', START_AT + 300, START_AT + 200, START_AT + 800)],
        finishAt: START_AT + 1100,
      },
      expected: [
        violation('schedule-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 100 }),
      ],
    },
    {
      defect: 'reports a finish it did not compute',
      route: { ...routeThrough([{ placeId: 'place-a' }]), finishAt: START_AT + 1500 },
      expected: [violation('schedule-mismatch', { seconds: 300 })],
    },
  ])('catches a planner that $defect', ({ route, expected }) => {
    expect(verifyRoute(problemOf(twoPlaces), route)).toEqual(expected);
  });

  // "Never trust the planner's totals": the budget and the hours are checked
  // on the times the verifier computes, whatever the Route states.
  it('finds the Route over the budget when its stated times hide it', () => {
    const problem = problemOf(twoPlaces, { timeBudgetSeconds: 1800, bufferSeconds: 300 });
    // Every leg is stated as a minute, so the stated finish is 1380 seconds in.
    const route: PlannedRoute = {
      ...routeThrough([]),
      stops: [
        stopAt('place-a', START_AT + 60, START_AT + 60, START_AT + 660),
        stopAt('place-b', START_AT + 720, START_AT + 720, START_AT + 1320),
      ],
      legs: [{ travelSeconds: 60 }, { travelSeconds: 60 }, { travelSeconds: 60 }],
      finishAt: START_AT + 1380,
    };

    expect(verifyRoute(problem, route)).toEqual([
      violation('leg-time-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 240 }),
      violation('leg-time-mismatch', { stopIndex: 1, candidateId: 'place-b', seconds: 240 }),
      violation('leg-time-mismatch', { seconds: 240 }),
      violation('over-time-budget', { seconds: 600 }),
    ]);
  });

  it('finds a visit past closing when a shortened visit hides it', () => {
    const problem = problemOf([
      place('place-a', {
        hours: {
          confidence: 'known',
          intervals: [{ opensAt: START_AT, closesAt: START_AT + 800 }],
        },
      }),
    ]);
    // Stated as 500 seconds, the visit ends as the Place closes; it takes 600.
    const route: PlannedRoute = {
      ...routeThrough([]),
      stops: [stopAt('place-a', START_AT + 300, START_AT + 300, START_AT + 800)],
      legs: [{ travelSeconds: LEG }, { travelSeconds: LEG }],
      finishAt: START_AT + 1100,
    };

    expect(verifyRoute(problem, route)).toEqual([
      violation('visit-time-mismatch', { stopIndex: 0, candidateId: 'place-a', seconds: 100 }),
      violation('outside-opening-hours', { stopIndex: 0, candidateId: 'place-a', seconds: 100 }),
    ]);
  });

  it('keeps a wait: a later stop is timed from the stated start of the visit', () => {
    const problem = problemOf(twoPlaces, { timeBudgetSeconds: 2700, bufferSeconds: 300 });
    const route = routeThrough([{ placeId: 'place-a', waitSeconds: 400 }, { placeId: 'place-b' }]);

    // 2100 seconds of walking and visiting, 400 of waiting: 100 past the limit.
    expect(verifyRoute(problem, route)).toEqual([violation('over-time-budget', { seconds: 100 })]);
  });
});

// ── The time budget and the buffer ──────────────────────────────────────────

describe('the time budget', () => {
  it('ends the Route by the buffer earlier (RTE-5)', () => {
    const route = routeThrough([{ placeId: 'place-a' }]);

    expect(
      verifyRoute(problemOf(twoPlaces, { timeBudgetSeconds: 1200, bufferSeconds: 0 }), route),
    ).toEqual([]);
    expect(
      verifyRoute(problemOf(twoPlaces, { timeBudgetSeconds: 1200, bufferSeconds: 300 }), route),
    ).toEqual([violation('over-time-budget', { seconds: 300 })]);
  });

  it('holds for the walk from the start to the finish too', () => {
    const problem = problemOf([], { timeBudgetSeconds: 200, bufferSeconds: 0 });

    expect(verifyRoute(problem, routeThrough([]))).toEqual([
      violation('over-time-budget', { seconds: 100 }),
    ]);
  });

  it('leaves no time at all when the buffer is longer than the budget', () => {
    const problem = problemOf([], { timeBudgetSeconds: 100, bufferSeconds: 600 });

    expect(verifyRoute(problem, routeThrough([]))).toEqual([
      violation('over-time-budget', { seconds: LEG }),
    ]);
  });
});

// ── Opening hours ───────────────────────────────────────────────────────────

describe('opening hours', () => {
  const open = (...intervals: [number, number][]) => ({
    confidence: 'known' as const,
    intervals: intervals.map(([from, to]) => ({
      opensAt: START_AT + from,
      closesAt: START_AT + to,
    })),
  });
  /** The visit lasts from 300 to 900 seconds after the start. */
  const visitOf = (hours: ReturnType<typeof open>) =>
    verifyRoute(problemOf([place('place-a', { hours })]), routeThrough([{ placeId: 'place-a' }]));
  const outside = (seconds: number | null) =>
    violation('outside-opening-hours', { stopIndex: 0, candidateId: 'place-a', seconds });

  it('hold a visit that fills an interval from its first second to its last', () => {
    expect(visitOf(open([300, 900]))).toEqual([]);
  });

  it('refuse a visit that ends after closing, by how long', () => {
    expect(visitOf(open([0, 780]))).toEqual([outside(120)]);
  });

  it('refuse a visit that starts before opening, by how long', () => {
    expect(visitOf(open([420, 5000]))).toEqual([outside(120)]);
  });

  it('refuse a visit longer than the interval, by both ends together', () => {
    expect(visitOf(open([400, 800]))).toEqual([outside(200)]);
  });

  it('take the interval the visit fits, wherever it is in the list', () => {
    expect(visitOf(open([5000, 6000], [0, 100], [200, 1000]))).toEqual([]);
  });

  it('refuse a visit that spans two intervals: it must be inside one', () => {
    // Against the first interval the visit ends 400 late; against the second it starts 300 early.
    expect(visitOf(open([0, 500], [600, 2000]))).toEqual([outside(300)]);
  });

  it('measure the breach against the interval that is nearest', () => {
    expect(visitOf(open([0, 100], [350, 2000], [5000, 6000]))).toEqual([outside(50)]);
  });

  it('refuse a Place that is closed for the whole horizon, without a size', () => {
    expect(visitOf(open())).toEqual([outside(null)]);
  });

  it('are those of a Break too', () => {
    const problem = problemOf([breakOption('break-a', { hours: open([0, 800]) })]);

    expect(verifyRoute(problem, routeThrough([{ breakId: 'break-a' }]))).toEqual([
      violation('outside-opening-hours', { stopIndex: 0, candidateId: 'break-a', seconds: 100 }),
    ]);
  });

  it('do not bind a Place whose hours are unknown', () => {
    const problem = problemOf([place('place-a', { hours: { confidence: 'unknown' } })]);

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([]);
  });
});

// ── Dealbreakers ────────────────────────────────────────────────────────────

describe('Dealbreakers', () => {
  const flagged = (dealbreaker: Dealbreaker) =>
    dealbreaker === 'no-inside'
      ? place('place-a', { experience: 'inside', hours: HOURS_ALL_DAY })
      : place('place-a', { flags: { [dealbreakerFlags[dealbreaker]]: true } });
  const route = routeThrough([{ placeId: 'place-a' }]);

  it.each(dealbreakers)('%s refuses a Place that carries its flag', (dealbreaker) => {
    const problem = problemOf([flagged(dealbreaker)], {
      party: { members: [member('member-1', { dealbreakers: [dealbreaker] })] },
    });

    expect(verifyRoute(problem, route)).toEqual([
      violation('dealbreaker', { stopIndex: 0, candidateId: 'place-a', dealbreaker }),
    ]);
  });

  it.each(dealbreakers)('%s lets a Place without its flag through', (dealbreaker) => {
    const problem = problemOf([place('place-a')], {
      party: { members: [member('member-1', { dealbreakers: [dealbreaker] })] },
    });

    expect(verifyRoute(problem, route)).toEqual([]);
  });

  it('of any member bind the whole Party', () => {
    const problem = problemOf([place('place-a', { flags: { paidEntry: true } })], {
      party: {
        members: [
          member('member-1'),
          member('member-2'),
          member('member-3', { dealbreakers: ['no-paid-entry'] }),
        ],
      },
    });

    expect(verifyRoute(problem, route)).toEqual([
      violation('dealbreaker', {
        stopIndex: 0,
        candidateId: 'place-a',
        dealbreaker: 'no-paid-entry',
      }),
    ]);
  });

  it('are named once however many members hold them, in the order of the contract', () => {
    const problem = problemOf(
      [place('place-a', { flags: { religious: true, alcohol: true, stairs: true } })],
      {
        party: {
          members: [
            member('member-1', { dealbreakers: ['no-religious', 'no-alcohol'] }),
            member('member-2', { dealbreakers: ['no-alcohol', 'no-paid-entry'] }),
          ],
        },
      },
    );

    expect(verifyRoute(problem, route)).toEqual([
      violation('dealbreaker', { stopIndex: 0, candidateId: 'place-a', dealbreaker: 'no-alcohol' }),
      violation('dealbreaker', {
        stopIndex: 0,
        candidateId: 'place-a',
        dealbreaker: 'no-religious',
      }),
    ]);
  });

  it('do not concern a Break', () => {
    const problem = problemOf([breakOption('break-a')], {
      party: { members: [member('member-1', { dealbreakers: [...dealbreakers] })] },
    });

    expect(verifyRoute(problem, routeThrough([{ breakId: 'break-a' }]))).toEqual([]);
  });
});

// ── Statuses, unknown hours and their warnings ──────────────────────────────

describe('statuses and warnings', () => {
  const at = (stopIndex: number) => ({ stopIndex, candidateId: 'place-a' });

  it('never let a permanently closed Place be a stop, seen from outside or visited inside', () => {
    for (const experience of ['outside', 'inside'] as const) {
      const problem = problemOf([
        place('place-a', { experience, status: 'permanently-closed', hours: HOURS_ALL_DAY }),
      ]);

      expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([
        violation('permanently-closed', at(0)),
      ]);
    }
  });

  it('ask a temporarily closed Place seen from outside for its warning', () => {
    const problem = problemOf([place('place-a', { status: 'temporarily-closed' })]);

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([
      violation('warning-missing', at(0)),
    ]);
    expect(
      verifyRoute(
        problem,
        routeThrough([{ placeId: 'place-a', warnings: ['temporarily-closed'] }]),
      ),
    ).toEqual([]);
  });

  it('refuse a temporarily closed Place visited inside once, with or without a warning', () => {
    const problem = problemOf([
      place('place-a', {
        experience: 'inside',
        status: 'temporarily-closed',
        hours: HOURS_ALL_DAY,
      }),
    ]);

    for (const warnings of [[], ['temporarily-closed']] as const) {
      expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a', warnings }]))).toEqual([
        violation('temporarily-closed-inside', at(0)),
      ]);
    }
  });

  it('ask for the warning of unknown hours only where the Party goes inside', () => {
    const inside = problemOf([place('place-a', { experience: 'inside' })]);
    const outside = problemOf([place('place-a', { experience: 'outside' })]);
    const bare = routeThrough([{ placeId: 'place-a' }]);

    expect(verifyRoute(inside, bare)).toEqual([violation('warning-missing', at(0))]);
    expect(verifyRoute(outside, bare)).toEqual([]);
  });

  it('refuse a Place with unknown hours once when the person excluded them', () => {
    const problem = problemOf([place('place-a', { experience: 'inside' })], {
      excludeUnknownHours: true,
    });

    // The warning would not make the stop allowed, so it is not asked for.
    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([
      violation('unknown-hours-excluded', at(0)),
    ]);
  });

  it('let a Place visited inside with known hours through when unknown hours are excluded', () => {
    const problem = problemOf([place('place-a', { experience: 'inside', hours: HOURS_ALL_DAY })], {
      excludeUnknownHours: true,
    });

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([]);
  });

  it('do not mind a Place whose status is unknown', () => {
    const problem = problemOf([place('place-a', { status: 'unknown' })]);

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([]);
  });
});

// ── Pinned Places and Breaks ────────────────────────────────────────────────

describe('pinned Places and Breaks', () => {
  it('name every pinned Place that is missing, in the order they were pinned', () => {
    const problem = problemOf([place('place-a'), place('place-b'), place('place-c')], {
      pinnedPlaceIds: ['place-c', 'place-a', 'place-b'],
    });

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([
      violation('pinned-place-missing', { candidateId: 'place-c' }),
      violation('pinned-place-missing', { candidateId: 'place-b' }),
    ]);
  });

  it('do not ask for a Break the problem does not require', () => {
    const problem = problemOf([place('place-a'), breakOption('break-a')]);

    expect(verifyRoute(problem, routeThrough([{ placeId: 'place-a' }]))).toEqual([]);
    expect(verifyRoute(problem, routeThrough([{ breakId: 'break-a' }]))).toEqual([]);
  });

  it('do not count a Break the problem does not offer', () => {
    const problem = problemOf([place('place-a'), breakOption('break-a')], {
      break: { required: true },
    });

    expect(verifyRoute(problem, routeThrough([{ breakId: 'break-elsewhere' }]))).toEqual([
      violation('unknown-stop', { stopIndex: 0, candidateId: 'break-elsewhere' }),
      violation('break-missing'),
    ]);
  });
});

// ── Every violation, and a Route edited by hand ─────────────────────────────

describe('the list of violations', () => {
  const problem = problemOf(
    [
      place('place-a', { flags: { alcohol: true } }),
      place('place-b', { status: 'permanently-closed' }),
      place('place-c'),
    ],
    {
      party: { members: [member('member-1', { dealbreakers: ['no-alcohol'] })] },
      pinnedPlaceIds: ['place-c'],
      timeBudgetSeconds: 2000,
      bufferSeconds: 0,
      break: { required: true },
    },
  );
  const broken = routeThrough([{ placeId: 'place-a' }, { placeId: 'place-b' }], {
    travelMode: 'bicycle',
  });
  const everything = [
    violation('travel-mode-mismatch'),
    violation('dealbreaker', { stopIndex: 0, candidateId: 'place-a', dealbreaker: 'no-alcohol' }),
    violation('permanently-closed', { stopIndex: 1, candidateId: 'place-b' }),
    violation('over-time-budget', { seconds: 100 }),
    violation('pinned-place-missing', { candidateId: 'place-c' }),
    violation('break-missing'),
  ];

  it('holds every constraint the Route breaks, not the first one', () => {
    expect(verifyRoute(problem, broken)).toEqual(everything);
  });

  it('is returned for a Route edited by hand, which is not rejected (EDT-1)', () => {
    expect(verifyRoute(problem, { ...broken, origin: 'edited' })).toEqual(everything);
  });

  it('says "over by 12 minutes" of an edit that adds a Place too many', () => {
    const tight = problemOf(twoPlaces, { timeBudgetSeconds: 1380, bufferSeconds: 0 });
    const before = routeThrough([{ placeId: 'place-a' }], { origin: 'edited' });
    const after = routeThrough([{ placeId: 'place-a' }, { placeId: 'place-b' }], {
      origin: 'edited',
    });

    expect(verifyRoute(tight, before)).toEqual([]);
    expect(verifyRoute(tight, after)).toEqual([violation('over-time-budget', { seconds: 720 })]);
  });

  it('is empty for an edited Route that keeps every constraint', () => {
    expect(
      verifyRoute(
        problemOf(twoPlaces),
        routeThrough([{ placeId: 'place-b' }], { origin: 'edited' }),
      ),
    ).toEqual([]);
  });
});

// ── Whatever it is given ────────────────────────────────────────────────────

describe('for any problem and any Route', () => {
  const anyProblem = planningProblemArbitrary();

  it('reports in the shape of the contract and never throws', () => {
    fc.assert(
      fc.property(anyProblem, plannedRouteArbitrary, (problem, route) => {
        for (const item of verifyRoute(problem, route)) {
          expect(routeViolationSchema.parse(item)).toEqual(item);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('says the same of the same Route, whoever composed it', () => {
    fc.assert(
      fc.property(anyProblem, plannedRouteArbitrary, (problem, route) => {
        const asPlanned = verifyRoute(problem, { ...route, origin: 'planner' });

        expect(verifyRoute(problem, { ...route, origin: 'planner' })).toEqual(asPlanned);
        expect(verifyRoute(problem, { ...route, origin: 'edited' })).toEqual(asPlanned);
      }),
      { numRuns: 500 },
    );
  });

  it('does not depend on the order in which the problem lists its candidates', () => {
    fc.assert(
      fc.property(anyProblem, plannedRouteArbitrary, (problem, route) => {
        // The Route is aimed at the problem: its stops are candidates where there are any.
        const aimed: PlannedRoute = {
          ...route,
          stops: route.stops.map((stop, index) => {
            const candidate = problem.candidates[index % Math.max(1, problem.candidates.length)];
            const { arriveAt, visitStartAt, departAt } = stop;
            const times = { arriveAt, visitStartAt, departAt };
            if (candidate === undefined) return stop;
            return candidate.type === 'place'
              ? { type: 'place', placeId: candidate.placeId, ...times, warnings: [], why: [] }
              : { type: 'break', breakId: candidate.breakId, ...times };
          }),
        };

        // The same problem with its candidates in reverse, and the matrix to match.
        const count = problem.candidates.length;
        const node = (index: number) => (index < 2 ? index : count + 3 - index);
        const size = count + 2;
        const reversed: PlanningProblem = {
          ...problem,
          candidates: [...problem.candidates].reverse(),
          travel: {
            ...problem.travel,
            seconds: Array.from({ length: size }, (_, from) =>
              Array.from(
                { length: size },
                (__, to) => problem.travel.seconds[node(from)]?.[node(to)] ?? null,
              ),
            ),
          },
        };

        expect(planningProblemSchema.safeParse(reversed).success).toBe(true);
        expect(verifyRoute(reversed, aimed)).toEqual(verifyRoute(problem, aimed));
      }),
      { numRuns: 500 },
    );
  });
});

import {
  dealbreakers,
  type PlannedRoute,
  type PlanningAnswer,
  planningErrorCodes,
  type PlanningProblem,
  type Relaxation,
  relaxationSchema,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { bufferSecondsOf, currentPlannerConfig } from './config.ts';
import { exclusionRule } from './exclude.ts';
import { planRoute } from './plan-route.ts';
import { applyRelaxation } from './relax.ts';
import {
  breakOf,
  evenTravel,
  memberOf,
  placeOf,
  problemOf,
  START_AT,
  townProblem,
  withCurrentConfig,
} from './testing/problems.ts';

const config = currentPlannerConfig;
const HOUR = 3600;

const firstOption = (problem: PlanningProblem): PlanningProblem => ({
  ...problem,
  optionNumber: 0,
});
const requests = planningProblemArbitrary().map(withCurrentConfig).map(firstOption);
const townRequests = fc.integer({ min: 0, max: 0x7fffffff }).map(townProblem).map(firstOption);

const known = (opensAt: number, closesAt: number) =>
  ({ confidence: 'known', intervals: [{ opensAt, closesAt }] }) as const;

type Infeasible = Extract<PlanningAnswer, { readonly outcome: 'infeasible' }>;

function infeasibleOf(answer: PlanningAnswer): Infeasible {
  if (answer.outcome !== 'infeasible') throw new Error(`A Route: ${JSON.stringify(answer)}`);
  return answer;
}

function routeOf(answer: PlanningAnswer): PlannedRoute {
  if (answer.outcome !== 'route') throw new Error(`No Route: ${JSON.stringify(answer)}`);
  return answer.route;
}

/** The Route a relaxation gives, accepted by the verifier for the relaxed problem. */
function relaxedRoute(problem: PlanningProblem, relaxation: Relaxation): PlannedRoute {
  const relaxed = applyRelaxation(problem, relaxation);
  const route = routeOf(planRoute(relaxed));

  expect(verifyRoute(relaxed, route)).toEqual([]);
  expect(route.stops.some((stop) => stop.type === 'place')).toBe(true);
  return route;
}

/** Two Places on one street: start, a, b, finish, a minute apart; three minutes from end to end. */
function street(overrides: Partial<PlanningProblem> = {}): PlanningProblem {
  return problemOf([placeOf('place-a'), placeOf('place-b')], {
    timeBudgetSeconds: HOUR,
    bufferSeconds: 300,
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
    ...overrides,
  });
}

describe('the edge cases of the specification, §4.5, each by its own code', () => {
  it('the time budget is shorter than the travel from start to finish: `budget-below-travel`, with the minimal budget stated', () => {
    // Fifty seconds are left after the buffer; the walk alone takes 180.
    const problem = street({ timeBudgetSeconds: 350, bufferSeconds: 300 });
    const answer = infeasibleOf(planRoute(problem));

    expect(answer.reason).toBe('budget-below-travel');
    // The least Route is one Place: a minute there, ten at it, two on.
    expect(answer.relaxations).toEqual([{ relax: 'time-budget', addSeconds: 780 - 50 }]);
  });

  it('the stated minimal budget makes the request feasible when applied, and a second less does not', () => {
    const problem = street({ timeBudgetSeconds: 350, bufferSeconds: 300 });
    const [first] = infeasibleOf(planRoute(problem)).relaxations;
    if (first?.relax !== 'time-budget') throw new Error('More time expected.');

    const route = relaxedRoute(problem, first);
    expect(route.stops).toHaveLength(1);
    expect(route.finishAt).toBe(START_AT + 780);

    const short = applyRelaxation(problem, { ...first, addSeconds: first.addSeconds - 1 });
    expect(planRoute(short).outcome).toBe('infeasible');
  });

  it('the stated minimal budget is enough for a request that states its buffer as a share of the budget, as the API does', () => {
    const withBuffer = (timeBudgetSeconds: number) =>
      street({ timeBudgetSeconds, bufferSeconds: bufferSecondsOf(config, timeBudgetSeconds) });
    const problem = withBuffer(150);
    const answer = infeasibleOf(planRoute(problem));
    const [first] = answer.relaxations;
    if (first?.relax !== 'time-budget') throw new Error('More time expected.');

    expect(answer.reason).toBe('budget-below-travel');
    // 780 seconds have to be left after a tenth is kept free: 867 in all.
    expect(first.addSeconds).toBe(867 - 150);
    const asked = withBuffer(150 + first.addSeconds);
    expect(verifyRoute(asked, routeOf(planRoute(asked)))).toEqual([]);
    expect(planRoute(withBuffer(150 + first.addSeconds - 1)).outcome).toBe('infeasible');
  });

  it('the minimal budget holds the pinned Places too, by the exact search over them', () => {
    const problem = street({
      timeBudgetSeconds: 350,
      bufferSeconds: 300,
      pinnedPlaceIds: ['place-b', 'place-a'],
    });
    const answer = infeasibleOf(planRoute(problem));

    expect(answer.reason).toBe('budget-below-travel');
    // Both Places in the order of the street: three minutes of walking, twenty of visits.
    expect(answer.relaxations).toEqual([{ relax: 'time-budget', addSeconds: 1380 - 50 }]);
    const [first] = answer.relaxations;
    if (first === undefined) throw new Error('More time expected.');
    expect(relaxedRoute(problem, first).stops).toHaveLength(2);
  });

  it('every candidate is closed at the time asked: `all-closed`, with the start that finds one open', () => {
    const problem = problemOf(
      [
        placeOf('place-late', { hours: known(START_AT + 3 * HOUR, START_AT + 6 * HOUR) }),
        placeOf('place-later', { hours: known(START_AT + 4 * HOUR, START_AT + 6 * HOUR) }),
        placeOf('place-over', { hours: known(START_AT - 5 * HOUR, START_AT - HOUR) }),
      ],
      { timeBudgetSeconds: HOUR, bufferSeconds: 0 },
    );
    const answer = infeasibleOf(planRoute(problem));

    expect(answer.reason).toBe('all-closed');
    // The nearest change comes first: an hour and the visit and the way
    // earlier, for the Place that has closed. More time would be spent
    // waiting — three hours at the door of the next to open, the visit, the
    // minute on, and a tenth more for the buffer — and comes after.
    expect(answer.relaxations).toEqual([
      { relax: 'start-time', shiftSeconds: -(HOUR + 600 + 60) },
      { relax: 'time-budget', addSeconds: 12_734 - HOUR },
    ]);
    for (const relaxation of answer.relaxations) relaxedRoute(problem, relaxation);
  });

  it('every candidate is closed and only a later start helps: the shift brings the Party there as the Place opens', () => {
    const problem = problemOf(
      [placeOf('place-late', { hours: known(START_AT + 3 * HOUR, START_AT + 3 * HOUR + 900) })],
      { timeBudgetSeconds: HOUR, bufferSeconds: 0 },
    );
    const answer = infeasibleOf(planRoute(problem));
    const [first] = answer.relaxations;

    expect(answer.reason).toBe('all-closed');
    expect(first).toEqual({ relax: 'start-time', shiftSeconds: 3 * HOUR - 60 });
    if (first === undefined) throw new Error('A shift expected.');
    const [stop] = relaxedRoute(problem, first).stops;
    expect(stop?.arriveAt).toBe(START_AT + 3 * HOUR);
    expect(stop?.visitStartAt).toBe(START_AT + 3 * HOUR);
  });

  it('the person is outside any city with data: never a planning problem — the API answers with its own error code', () => {
    // The planner is given the Places of a city; with no city there is no
    // problem to give it. The code is the one of S1.0-08.
    expect(planningErrorCodes).toContain('planning.outside-any-city');
  });
});

describe('why nothing fits', () => {
  it('is `no-path` where the finish cannot be reached from the start, and nothing relaxes that', () => {
    const seconds = evenTravel(1, 60);
    const start = seconds[0];
    if (start !== undefined) start[1] = null;
    const problem = problemOf([placeOf('place-1')], { travel: { avoidsStairs: false, seconds } });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'no-path',
      relaxations: [],
    });
  });

  it('is `pinned-do-not-fit` where the opening hours of a pinned Place cannot be met, with the shift that meets them', () => {
    const problem = problemOf(
      [
        placeOf('place-1'),
        placeOf('pin-1', { hours: known(START_AT + 5 * HOUR, START_AT + 6 * HOUR) }),
      ],
      { pinnedPlaceIds: ['pin-1'], timeBudgetSeconds: 2 * HOUR, bufferSeconds: 0 },
    );
    const answer = infeasibleOf(planRoute(problem));

    expect(answer).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [
        // Five hours of waiting, the visit and the minute on: 18 660 seconds
        // after a tenth is kept free.
        { relax: 'time-budget', addSeconds: 20_734 - 2 * HOUR },
        { relax: 'start-time', shiftSeconds: 5 * HOUR - 60 },
        { relax: 'pinned-place', placeId: 'pin-1' },
      ],
    });
    for (const relaxation of answer.relaxations) relaxedRoute(problem, relaxation);
  });

  it('is `nothing-fits` where the Places are too far for the time, with the time the nearest one takes', () => {
    // Twenty minutes to either Place and twenty on; the walk itself takes one.
    const seconds = evenTravel(2, 1200);
    const set = (from: number, to: number, value: number) => {
      const row = seconds[from];
      if (row !== undefined) row[to] = value;
    };
    set(0, 1, 60);
    set(1, 0, 60);
    set(0, 3, 900);
    const problem = problemOf([placeOf('place-far'), placeOf('place-near')], {
      timeBudgetSeconds: 1800,
      bufferSeconds: 0,
      travel: { avoidsStairs: false, seconds },
    });
    const answer = infeasibleOf(planRoute(problem));

    expect(answer.reason).toBe('nothing-fits');
    // 900 there, 600 at it, 1200 on: 2700, and a tenth more for the buffer.
    expect(answer.relaxations).toEqual([{ relax: 'time-budget', addSeconds: 3000 - 1800 }]);
    relaxedRoute(problem, answer.relaxations[0] ?? expect.fail('no relaxation'));
  });

  it('is `nothing-fits` where the request has no Place at all, and offers nothing', () => {
    expect(planRoute(problemOf([breakOf('break-1')]))).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [],
    });
    expect(planRoute(problemOf([]))).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [],
    });
  });

  it('is `nothing-fits`, with nothing offered, where the time is too short and a pinned Place is forbidden as well', () => {
    const problem = street({
      timeBudgetSeconds: 350,
      bufferSeconds: 300,
      pinnedPlaceIds: ['place-a'],
      candidates: [placeOf('place-a', { status: 'permanently-closed' }), placeOf('place-b')],
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [],
    });
    // One change at a time: with the time added, the answer names the pin.
    expect(planRoute({ ...problem, timeBudgetSeconds: HOUR })).toEqual({
      outcome: 'infeasible',
      reason: 'pinned-do-not-fit',
      relaxations: [{ relax: 'pinned-place', placeId: 'place-a' }],
    });
  });

  it('is the same whichever option is asked for', () => {
    const problem = street({ timeBudgetSeconds: 350 });

    expect(planRoute({ ...problem, optionNumber: 4 })).toEqual(planRoute(problem));
    expect(planRoute({ ...problem, optionNumber: Number.MAX_SAFE_INTEGER })).toEqual(
      planRoute(problem),
    );
  });
});

describe('what to relax (RTE-10)', () => {
  const inside = (placeId: string, overrides: Parameters<typeof placeOf>[1] = {}) =>
    placeOf(placeId, {
      experience: 'inside',
      hours: known(START_AT, START_AT + 8 * HOUR),
      ...overrides,
    });

  it('is "allow going inside" where every Place is visited inside and the request says not to', () => {
    const problem = problemOf([inside('place-1'), inside('place-2')], { allowInside: false });
    const answer = infeasibleOf(planRoute(problem));

    expect(answer).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [{ relax: 'allow-inside' }],
    });
    relaxedRoute(problem, { relax: 'allow-inside' });
  });

  it('is "include Places with unknown hours" where those are all there is', () => {
    const problem = problemOf([inside('place-1', { hours: { confidence: 'unknown' } })], {
      excludeUnknownHours: true,
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [{ relax: 'include-unknown-hours' }],
    });
    const [stop] = relaxedRoute(problem, { relax: 'include-unknown-hours' }).stops;
    expect(stop?.type === 'place' && stop.warnings).toEqual(['unknown-hours']);
  });

  it('is "unpin this Place" for the pinned Place that is in the way, and for no other', () => {
    const problem = problemOf(
      [
        placeOf('pin-fine'),
        placeOf('pin-shut', { hours: known(START_AT - 3 * HOUR, START_AT - 2 * HOUR) }),
        placeOf('place-1'),
      ],
      { pinnedPlaceIds: ['pin-shut', 'pin-fine'], timeBudgetSeconds: HOUR },
    );
    const answer = infeasibleOf(planRoute(problem));

    expect(answer.reason).toBe('pinned-do-not-fit');
    expect(answer.relaxations).toEqual([
      // Two hours, the visit, and the minute from the start: the nearer of
      // the two ways to stand there while it is open.
      { relax: 'start-time', shiftSeconds: -(2 * HOUR + 600 + 60) },
      { relax: 'pinned-place', placeId: 'pin-shut' },
    ]);
    expect(
      relaxedRoute(problem, answer.relaxations[1] ?? expect.fail('no unpin')).stops.length,
    ).toBe(2);
  });

  it('is "start later or earlier" by the nearest shift that gives a Route, and a later one of two equally near', () => {
    // Open for ten minutes, an hour before the start would bring the Party
    // there and an hour after it would have left.
    const once = (opensAt: number) => ({ opensAt, closesAt: opensAt + 600 });
    const problem = problemOf(
      [
        placeOf('pin-1', {
          hours: {
            confidence: 'known',
            intervals: [once(START_AT + 60 - HOUR), once(START_AT + 60 + HOUR)],
          },
        }),
      ],
      { pinnedPlaceIds: ['pin-1'], timeBudgetSeconds: 1800, bufferSeconds: 0 },
    );
    const shifts = infeasibleOf(planRoute(problem)).relaxations.filter(
      (relaxation) => relaxation.relax === 'start-time',
    );

    expect(shifts).toEqual([{ relax: 'start-time', shiftSeconds: HOUR }]);
  });

  it('gives up the shift of the start after as many tries as the configuration says', () => {
    // Nine Places open before the start, each for less than its visit; the
    // tenth, the farthest back, is the only one a shift would meet.
    const closed = Array.from({ length: 9 }, (_, index) =>
      placeOf(`place-${index}`, {
        hours: known(START_AT - (index + 2) * HOUR, START_AT - (index + 2) * HOUR + 300),
      }),
    );
    const open = placeOf('place-open', {
      hours: known(START_AT - 20 * HOUR, START_AT - 19 * HOUR),
    });
    const problem = problemOf([...closed, open], { timeBudgetSeconds: HOUR, bufferSeconds: 0 });

    expect(config.relaxations.startShiftTries).toBe(8);
    expect(infeasibleOf(planRoute(problem)).relaxations).toEqual([]);
    expect(
      infeasibleOf(planRoute(problemOf([...closed.slice(0, 7), open], { timeBudgetSeconds: HOUR })))
        .relaxations,
    ).toEqual([{ relax: 'start-time', shiftSeconds: -(19 * HOUR + 600 + 60) }]);
  });

  it('lists the ways out in a fixed order: time, start, Break, inside, unknown hours, pins, Dealbreakers', () => {
    // A pinned Place visited inside, with a bar, with unknown hours, in a
    // request that forbids each of the three: none of them alone lets it in.
    const problem = problemOf(
      [
        placeOf('place-1'),
        placeOf('pin-1', { experience: 'inside', flags: { alcohol: true } }),
        breakOf('break-1', { hours: known(START_AT - 2 * HOUR, START_AT - HOUR) }),
      ],
      {
        party: { members: [memberOf({ dealbreakers: ['no-alcohol'] })] },
        allowInside: false,
        excludeUnknownHours: true,
        pinnedPlaceIds: ['pin-1'],
        break: { required: true },
      },
    );
    expect(infeasibleOf(planRoute(problem)).relaxations).toEqual([]);

    // Each obstacle by itself, with the Break that is closed beside it.
    const one = (overrides: Partial<PlanningProblem>, pin: Parameters<typeof placeOf>[1]) =>
      infeasibleOf(
        planRoute({
          ...problem,
          party: { members: [memberOf()] },
          allowInside: true,
          excludeUnknownHours: false,
          break: { required: false },
          ...overrides,
          candidates: [placeOf('place-1'), placeOf('pin-1', pin), breakOf('break-1')],
        }),
      ).relaxations.map((relaxation) => relaxation.relax);

    expect(one({ allowInside: false }, { experience: 'inside' })).toEqual([
      'allow-inside',
      'pinned-place',
    ]);
    expect(one({ excludeUnknownHours: true }, { experience: 'inside' })).toEqual([
      'include-unknown-hours',
      'pinned-place',
    ]);
    expect(
      one(
        { party: { members: [memberOf({ dealbreakers: ['no-stairs', 'no-alcohol'] })] } },
        { flags: { alcohol: true, stairs: true } },
      ),
    ).toEqual(['pinned-place']);
    expect(
      one(
        { party: { members: [memberOf({ dealbreakers: ['no-alcohol'] })] } },
        { flags: { alcohol: true } },
      ),
    ).toEqual(['pinned-place', 'dealbreaker']);
  });

  it('offers a Dealbreaker to the one who planned alone, and names it without anyone', () => {
    const problem = problemOf([placeOf('place-bar', { flags: { alcohol: true } })], {
      party: { members: [memberOf({ dealbreakers: ['no-alcohol', 'no-stairs'] })] },
    });
    const answer = infeasibleOf(planRoute(problem));

    // "No stairs" forbids no Place here, so lifting it is not offered.
    expect(answer.relaxations).toEqual([{ relax: 'dealbreaker', dealbreaker: 'no-alcohol' }]);
    expect(Object.keys(answer.relaxations[0] ?? {}).sort()).toEqual(['dealbreaker', 'relax']);
    relaxedRoute(problem, { relax: 'dealbreaker', dealbreaker: 'no-alcohol' });
  });

  it('never offers a Dealbreaker to a Party of several: the problem does not say who is asking', () => {
    const problem = problemOf([placeOf('place-bar', { flags: { alcohol: true } })], {
      party: {
        members: [memberOf({ dealbreakers: ['no-alcohol'] }), memberOf({ memberId: 'member-2' })],
      },
    });

    expect(planRoute(problem)).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [],
    });

    fc.assert(
      fc.property(
        planningProblemArbitrary({ maxMembers: 3 }).map(withCurrentConfig),
        (generated) => {
          const answer = planRoute(generated);
          fc.pre(answer.outcome === 'infeasible' && generated.party.members.length > 1);

          expect(answer.relaxations.some((relaxation) => relaxation.relax === 'dealbreaker')).toBe(
            false,
          );
        },
      ),
      { numRuns: 300 },
    );
  }, 120_000);
});

describe('applying a relaxation', () => {
  const problem = problemOf([placeOf('place-1'), placeOf('place-2')], {
    party: {
      members: [
        memberOf({ dealbreakers: ['no-alcohol', 'no-stairs'] }),
        memberOf({ memberId: 'member-2', dealbreakers: ['no-alcohol'] }),
      ],
    },
    allowInside: false,
    excludeUnknownHours: true,
    pinnedPlaceIds: ['place-1', 'place-2'],
    break: { required: true },
    travel: { avoidsStairs: true, seconds: evenTravel(2, 60) },
  });
  const changed = (relaxation: Relaxation): Partial<PlanningProblem> => {
    const relaxed = applyRelaxation(problem, relaxation);
    return Object.fromEntries(
      Object.entries(relaxed).filter(
        ([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(problem[key as keyof PlanningProblem]),
      ),
    );
  };

  it('changes the one thing the relaxation names, and nothing else', () => {
    expect(changed({ relax: 'time-budget', addSeconds: 90 })).toEqual({
      timeBudgetSeconds: problem.timeBudgetSeconds + 90,
    });
    expect(changed({ relax: 'start-time', shiftSeconds: 600 })).toEqual({
      startAt: START_AT + 600,
    });
    expect(changed({ relax: 'start-time', shiftSeconds: -600 })).toEqual({
      startAt: START_AT - 600,
    });
    expect(changed({ relax: 'allow-inside' })).toEqual({ allowInside: true });
    expect(changed({ relax: 'include-unknown-hours' })).toEqual({ excludeUnknownHours: false });
    expect(changed({ relax: 'pinned-place', placeId: 'place-1' })).toEqual({
      pinnedPlaceIds: ['place-2'],
    });
    expect(changed({ relax: 'break' })).toEqual({ break: { required: false } });
  });

  it('lifts a Dealbreaker for every member who has it, and leaves their others', () => {
    const relaxed = applyRelaxation(problem, { relax: 'dealbreaker', dealbreaker: 'no-alcohol' });

    expect(relaxed.party.members.map((member) => member.dealbreakers)).toEqual([['no-stairs'], []]);
    expect(Object.keys(changed({ relax: 'dealbreaker', dealbreaker: 'no-alcohol' }))).toEqual([
      'party',
    ]);
  });

  it('knows every relaxation of the contract', () => {
    // A record of the kinds, so that one added to the contract has to be added here.
    const samples: Readonly<Record<Relaxation['relax'], Relaxation>> = {
      'time-budget': { relax: 'time-budget', addSeconds: 1 },
      'start-time': { relax: 'start-time', shiftSeconds: 1 },
      'allow-inside': { relax: 'allow-inside' },
      'include-unknown-hours': { relax: 'include-unknown-hours' },
      dealbreaker: { relax: 'dealbreaker', dealbreaker: dealbreakers[0] },
      'pinned-place': { relax: 'pinned-place', placeId: 'place-1' },
      break: { relax: 'break' },
    };

    for (const relaxation of Object.values(samples)) {
      expect(relaxationSchema.parse(relaxation)).toEqual(relaxation);
      expect(applyRelaxation(problem, relaxation)).not.toEqual(problem);
    }
  });
});

describe('every relaxation the planner suggests', () => {
  /** A generated request that has no Route and is offered a way out. */
  const stuck = (source: fc.Arbitrary<PlanningProblem>) =>
    source
      .map((problem) => ({ problem, answer: planRoute(problem) }))
      .filter(({ answer }) => answer.outcome === 'infeasible' && answer.relaxations.length > 0)
      .map(({ problem, answer }) => ({ problem, answer: infeasibleOf(answer) }));

  it('applying the first suggested relaxation to a generated infeasible problem yields a Route the verifier accepts', () => {
    const kinds = new Set<string>();
    fc.assert(
      fc.property(stuck(requests), ({ problem, answer }) => {
        const [first] = answer.relaxations;
        if (first === undefined) throw new Error('A relaxation expected.');
        kinds.add(first.relax);

        const relaxed = applyRelaxation(problem, first);
        const route = routeOf(planRoute(relaxed));
        expect(verifyRoute(relaxed, route)).toEqual([]);
      }),
      { numRuns: 1000 },
    );

    // Not one kind of way out carried the thousand runs.
    expect(kinds.size).toBeGreaterThanOrEqual(5);
  }, 240_000);

  it('yields a Route when applied alone, not only the first of them, in the problems of a town too', () => {
    const check = ({ problem, answer }: { problem: PlanningProblem; answer: Infeasible }): void => {
      for (const relaxation of answer.relaxations) {
        expect(relaxationSchema.parse(relaxation)).toEqual(relaxation);
        relaxedRoute(problem, relaxation);
      }
      // Each is offered once.
      const texts = answer.relaxations.map((relaxation) => JSON.stringify(relaxation));
      expect(new Set(texts).size).toBe(texts.length);
    };

    fc.assert(fc.property(stuck(requests), check), { numRuns: 300 });
    fc.assert(fc.property(stuck(townRequests), check), { numRuns: 60 });
  }, 240_000);

  it('gives more time that is enough for a buffer stated anew as well', () => {
    fc.assert(
      fc.property(stuck(requests), ({ problem, answer }) => {
        const time = answer.relaxations.find((relaxation) => relaxation.relax === 'time-budget');
        fc.pre(time !== undefined);

        const relaxed = applyRelaxation(problem, time);
        const anew = {
          ...relaxed,
          bufferSeconds: bufferSecondsOf(config, relaxed.timeBudgetSeconds),
        };
        expect(verifyRoute(anew, routeOf(planRoute(anew)))).toEqual([]);
      }),
      { numRuns: 300 },
    );
  }, 240_000);

  it('is there for most generated requests that have no Route, a path, and a Place the request does not forbid', () => {
    const answers = fc
      .sample(requests, { seed: 7, numRuns: 600 })
      .map((problem) => ({ problem, answer: planRoute(problem) }))
      .flatMap(({ problem, answer }) =>
        answer.outcome === 'infeasible' && answer.reason !== 'no-path' ? [{ problem, answer }] : [],
      );
    // Where the request forbids every Place it has, or has none, more than
    // one change is needed, or none helps.
    const withPlace = answers.filter(({ problem }) => {
      const exclusionsOf = exclusionRule(problem);
      return problem.candidates.some(
        (candidate) => candidate.type === 'place' && exclusionsOf(candidate).length === 0,
      );
    });
    const helped = withPlace.filter(({ answer }) => answer.relaxations.length > 0);

    expect(withPlace.length).toBeGreaterThan(150);
    expect(helped.length * 3).toBeGreaterThan(withPlace.length * 2);
    // Every reason but the one set aside is met.
    expect(new Set(answers.map(({ answer }) => answer.reason))).toEqual(
      new Set(['budget-below-travel', 'all-closed', 'pinned-do-not-fit', 'nothing-fits']),
    );
  }, 120_000);
});

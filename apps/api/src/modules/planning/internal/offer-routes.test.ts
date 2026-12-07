import {
  candidateNode,
  FINISH_NODE,
  FIRST_OPTIONS,
  type PlannedRoute,
  type PlanningAnswer,
  type RouteStop,
  type RouteViolation,
  routeRequestAnswerSchema,
  START_NODE,
} from '@promenade/contracts';
import { pointOfNode } from '@promenade/geo';
import { currentPlannerConfig } from '@promenade/planner/config';
import { describe, expect, it } from 'vitest';

import { groundOfPrepared } from './editing/route-ground.ts';
import { loadCity } from './loaded-cities.ts';
import {
  legLinesOf,
  type Plan,
  type PlanFirstOptions,
  type Planner,
  breaksOfAnswer,
  placesOfAnswer,
  planOption,
  planRequest,
  stopsAreOpen,
} from './offer-routes.ts';
import { defaultPlanningSettings } from './planning.settings.ts';
import { breakIdAt, type PreparedRequest, prepareRequest } from './prepare-request.ts';
import { routeRequest } from './testing/requests.ts';
import { nodeOfPlace, onTheStreet, publishedTown, TUESDAY_MORNING } from './testing/town.ts';

const town = publishedTown();
const city = loadCity(town, 'foot');

function prepare(change: Parameters<typeof routeRequest>[0] = {}): PreparedRequest {
  return prepareRequest({
    request: routeRequest(change),
    startAt: TUESDAY_MORNING,
    city,
    settings: defaultPlanningSettings,
    config: currentPlannerConfig,
  });
}

/**
 * A Route through the given candidates, timed by the travel times of the
 * problem with no waiting — written by hand, as a planner would return it.
 */
function routeThrough(
  prepared: PreparedRequest,
  ids: readonly string[],
  optionNumber = 0,
): PlannedRoute {
  const { problem } = prepared;
  const nodes = ids.map((id) => {
    const index = problem.candidates.findIndex(
      (candidate) => (candidate.type === 'place' ? candidate.placeId : candidate.breakId) === id,
    );
    if (index === -1) throw new Error(`"${id}" is no candidate of the problem.`);
    return { id, index, node: candidateNode(index) };
  });

  const stops: RouteStop[] = [];
  const legs: { travelSeconds: number }[] = [];
  let clock = problem.startAt;
  let from: number = START_NODE;
  for (const { id, index, node } of nodes) {
    const travelSeconds = problem.travel.seconds[from]?.[node] ?? 0;
    const candidate = problem.candidates[index];
    const times = {
      arriveAt: clock + travelSeconds,
      visitStartAt: clock + travelSeconds,
      departAt: clock + travelSeconds + (candidate?.visitSeconds ?? 0),
    };
    legs.push({ travelSeconds });
    stops.push(
      candidate?.type === 'break'
        ? { type: 'break', breakId: id, ...times }
        : { type: 'place', placeId: id, ...times, warnings: [], why: [] },
    );
    clock = times.departAt;
    from = node;
  }
  const last = problem.travel.seconds[from]?.[FINISH_NODE] ?? 0;
  legs.push({ travelSeconds: last });

  return {
    origin: 'planner',
    travelMode: 'foot',
    optionNumber,
    character: 'classic',
    startAt: problem.startAt,
    stops,
    legs,
    finishAt: clock + last,
  };
}

const accepted = (route: PlannedRoute) => ({
  answer: { outcome: 'route', route } as const,
  violations: [],
});
const violation = (code: RouteViolation['code']): RouteViolation => ({
  code,
  stopIndex: null,
  candidateId: null,
  seconds: null,
  dealbreaker: null,
});

/** A planner that answers each option number with what the table says. */
/**
 * A planner that answers each option number from a table, and remembers what
 * it was asked: an option by its number, or the first options in one run.
 */
function planning(
  table: Readonly<Record<number, Awaited<ReturnType<Plan>> | PlanningAnswer['outcome']>>,
): Planner & { asked: (number | 'first-options')[] } {
  const asked: (number | 'first-options')[] = [];
  const answerOf = (optionNumber: number): Awaited<ReturnType<Plan>> => {
    const entry = table[optionNumber] ?? 'no-further-option';
    if (typeof entry !== 'string') return entry;
    return {
      answer:
        entry === 'infeasible'
          ? {
              outcome: 'infeasible',
              reason: 'budget-below-travel',
              relaxations: [{ relax: 'time-budget', addSeconds: 600 }],
            }
          : { outcome: 'no-further-option' },
      violations: [],
    };
  };
  const plan: Plan = (problem) => {
    asked.push(problem.optionNumber);
    return Promise.resolve(answerOf(problem.optionNumber));
  };
  const planFirstOptions: PlanFirstOptions = () => {
    asked.push('first-options');
    const routes: PlannedRoute[] = [];
    const violations: (readonly RouteViolation[])[] = [];
    for (let number = 0; number < FIRST_OPTIONS; number += 1) {
      const { answer, violations: found } = answerOf(number);
      if (number === 0 && answer.outcome === 'infeasible') {
        return Promise.resolve({ answer, violations: [] });
      }
      if (answer.outcome !== 'route') break;
      routes.push(answer.route);
      violations.push(found);
    }
    return Promise.resolve({ answer: { outcome: 'options', routes }, violations });
  };
  return { plan, planFirstOptions, asked };
}

describe('the walking line of every leg of a Route (RTE-19)', () => {
  const prepared = prepare();
  const route = routeThrough(prepared, ['fountain', 'gallery', 'oak']);
  const lines = legLinesOf(prepared, route) ?? [];

  it('is one line per leg, in the order of the legs', () => {
    expect(lines).toHaveLength(route.legs.length);
  });

  it('begins where its leg begins and ends where it ends', () => {
    const ends = [
      prepared.startNode,
      nodeOfPlace(town, 'fountain'),
      nodeOfPlace(town, 'gallery'),
      nodeOfPlace(town, 'oak'),
      prepared.finishNode,
    ].map((node) => {
      const { latitude, longitude } = pointOfNode(city.nodes, node);
      return [longitude, latitude];
    });

    lines.forEach((line, leg) => {
      expect(line[0]).toEqual(ends[leg]);
      expect(line.at(-1)).toEqual(ends[leg + 1]);
    });
    // A Place stands at a node of its own, so the line ends at the Place itself.
    const gallery = town.places.find((place) => place.placeId === 'gallery');
    expect(lines[1]?.at(-1)).toEqual([gallery?.location.longitude, gallery?.location.latitude]);
  });

  it('follows the street: the start, one stretch, and the way to the door of the fountain', () => {
    const street = (meters: number): number[] => {
      const { latitude, longitude } = onTheStreet(meters);
      return [longitude, latitude];
    };

    expect(lines[0]?.slice(0, 2)).toEqual([street(0), street(100)]);
    expect(lines[0]).toHaveLength(3);
  });

  it('goes round the stairs for a Party that rules them out', () => {
    const noStairs = prepare({
      members: [
        { memberId: 'member-1', interests: [], dealbreakers: ['no-stairs'], pace: 'normal' },
      ],
    });
    const withStairs = legLinesOf(prepared, routeThrough(prepared, ['cafe']))?.[0] ?? [];
    const without = legLinesOf(noStairs, routeThrough(noStairs, ['cafe']))?.[0] ?? [];

    // s0 s1 s2 —short cut— s4 s5 and the door; or every stretch of the street.
    expect(withStairs).toHaveLength(6);
    expect(without).toHaveLength(7);
  });

  it('is its one position twice for a leg that goes nowhere', () => {
    const oak = town.places.find((place) => place.placeId === 'oak');
    if (oak === undefined) throw new Error('The town has an oak.');
    const fromTheOak = prepare({ start: { kind: 'point', ...oak.location } });

    const first = legLinesOf(fromTheOak, routeThrough(fromTheOak, ['oak']))?.[0];

    expect(first).toEqual([
      [oak.location.longitude, oak.location.latitude],
      [oak.location.longitude, oak.location.latitude],
    ]);
  });

  it('leads to a Break where the Break is taken', () => {
    const withBreak = legLinesOf(prepared, routeThrough(prepared, [breakIdAt('cafe')])) ?? [];
    const cafe = pointOfNode(city.nodes, nodeOfPlace(town, 'cafe'));

    expect(withBreak[0]?.at(-1)).toEqual([cafe.longitude, cafe.latitude]);
  });

  it('is the same on every repetition', () => {
    const first = JSON.stringify(lines);

    for (let run = 0; run < 10; run += 1) {
      expect(JSON.stringify(legLinesOf(prepare(), route))).toBe(first);
    }
  });

  it('is missing for a Route with a stop the problem does not hold, or a leg with no path', () => {
    const unknown: PlannedRoute = {
      ...route,
      stops: [{ ...(route.stops[0] as RouteStop & { type: 'place' }), placeId: 'no-such-place' }],
      legs: route.legs.slice(0, 2),
    };
    const toNowhere = prepare({ pinnedPlaceIds: ['apart'] });

    expect(legLinesOf(prepared, unknown)).toBeNull();
    expect(legLinesOf(toNowhere, routeThrough(toNowhere, ['apart']))).toBeNull();
  });
});

describe('the check of the chosen Places when the Route is built (RTE-12)', () => {
  const prepared = prepare();

  it('passes a Route whose visits lie in the opening intervals of its Places', () => {
    // Ten in the morning: the gallery opens at ten.
    expect(stopsAreOpen(prepared, routeThrough(prepared, ['fountain', 'gallery']))).toBe(true);
  });

  it('fails a visit that begins before the Place opens or ends after it closes', () => {
    const early = prepareRequest({
      request: routeRequest(),
      startAt: TUESDAY_MORNING - 3600,
      city,
      settings: defaultPlanningSettings,
      config: currentPlannerConfig,
    });

    expect(stopsAreOpen(early, routeThrough(early, ['gallery']))).toBe(false);
    expect(stopsAreOpen(early, routeThrough(early, ['fountain']))).toBe(true);
  });

  it('fails a Place that the version says is closed for good, or closed for now and visited inside', () => {
    const closedTown = (status: 'permanently-closed' | 'temporarily-closed') =>
      prepareRequest({
        request: routeRequest(),
        startAt: TUESDAY_MORNING,
        city: loadCity(
          publishedTown('town-closed', (places) =>
            places.map((one) =>
              one.placeId === 'gallery' || one.placeId === 'fountain'
                ? { ...one, place: { ...one.place, status } }
                : one,
            ),
          ),
          'foot',
        ),
        settings: defaultPlanningSettings,
        config: currentPlannerConfig,
      });

    const forGood = closedTown('permanently-closed');
    const forNow = closedTown('temporarily-closed');

    expect(stopsAreOpen(forGood, routeThrough(forGood, ['fountain']))).toBe(false);
    // Seen from outside, the fountain is still there to be seen.
    expect(stopsAreOpen(forNow, routeThrough(forNow, ['fountain']))).toBe(true);
    expect(stopsAreOpen(forNow, routeThrough(forNow, ['gallery']))).toBe(false);
  });

  it('fails a Place the version does not hold', () => {
    const route = routeThrough(prepared, ['fountain']);
    const other = prepareRequest({
      request: routeRequest(),
      startAt: TUESDAY_MORNING,
      city: loadCity(
        publishedTown('town-without', (places) =>
          places.filter((one) => one.placeId !== 'fountain'),
        ),
        'foot',
      ),
      settings: defaultPlanningSettings,
      config: currentPlannerConfig,
    });

    expect(stopsAreOpen(other, route)).toBe(false);
  });
});

describe('one option of a request', () => {
  const prepared = prepare();
  const route = routeThrough(prepared, ['fountain', 'oak'], 1);

  it('is asked of the planner by its number, and offered with its lines when the verifier accepts it', async () => {
    const plan = planning({ 1: accepted(route) });

    const outcome = await planOption(prepared, 1, plan.plan);

    expect(plan.asked).toEqual([1]);
    expect(outcome).toEqual({
      kind: 'offered',
      offered: {
        route,
        legLines: legLinesOf(prepared, route),
        travel: groundOfPrepared(prepared, route, []),
      },
    });
  });

  it('is never offered when the verifier rejects it: it comes back with the codes', async () => {
    const plan = planning({
      1: {
        answer: { outcome: 'route', route },
        violations: [
          violation('over-time-budget'),
          violation('leg-time-mismatch'),
          violation('leg-time-mismatch'),
        ],
      },
    });

    expect(await planOption(prepared, 1, plan.plan)).toEqual({
      kind: 'rejected',
      optionNumber: 1,
      reasons: ['over-time-budget', 'leg-time-mismatch'],
    });
  });

  it('is never offered without the walking line of every leg', async () => {
    const stray: PlannedRoute = {
      ...route,
      stops: route.stops.map((stop) =>
        stop.type === 'place' ? { ...stop, placeId: 'no-such-place' } : stop,
      ),
    };

    expect(await planOption(prepared, 1, planning({ 1: accepted(stray) }).plan)).toEqual({
      kind: 'rejected',
      optionNumber: 1,
      reasons: ['walking-line-missing'],
    });
  });

  it('is never offered with a Place that is closed when it is checked again', async () => {
    const late: PlannedRoute = {
      ...routeThrough(prepared, ['gallery'], 1),
      startAt: TUESDAY_MORNING + 9 * 3600,
    };
    const shifted: PlannedRoute = {
      ...late,
      stops: late.stops.map((stop) => ({
        ...stop,
        arriveAt: stop.arriveAt + 9 * 3600,
        visitStartAt: stop.visitStartAt + 9 * 3600,
        departAt: stop.departAt + 9 * 3600,
      })),
    };

    expect(await planOption(prepared, 1, planning({ 1: accepted(shifted) }).plan)).toEqual({
      kind: 'rejected',
      optionNumber: 1,
      reasons: ['stop-closed-at-check'],
    });
  });
});

describe('how a request is answered (RTE-7, RTE-8)', () => {
  const prepared = prepare();
  const option = (number: number, ids: readonly string[]) =>
    accepted(routeThrough(prepared, ids, number));
  const broken = (number: number) => ({
    answer: { outcome: 'route', route: routeThrough(prepared, ['oak'], number) } as const,
    violations: [violation('outside-opening-hours')],
  });
  const numbers = (answer: Awaited<ReturnType<typeof planRequest>>['answer']) =>
    answer.outcome === 'options' ? answer.routes.map(({ route }) => route.optionNumber) : answer;

  it('option number 0 is answered with the first options, planned in one run, each once, in order', async () => {
    const plan = planning({
      0: option(0, ['fountain']),
      1: option(1, ['gallery']),
      2: option(2, ['oak']),
      3: option(3, ['far-tower']),
    });

    const { answer, rejected } = await planRequest(prepared, plan);

    expect(plan.asked).toEqual(['first-options']);
    expect(numbers(answer)).toEqual([0, 1, 2]);
    expect(rejected).toEqual([]);
    expect(routeRequestAnswerSchema.safeParse(answer).success).toBe(true);
  });

  it('stops at the first option that does not exist: fewer options, never the same Route twice', async () => {
    const plan = planning({ 0: option(0, ['fountain']), 1: option(1, ['gallery']) });

    const { answer } = await planRequest(prepared, plan);

    expect(plan.asked).toEqual(['first-options']);
    expect(numbers(answer)).toEqual([0, 1]);
  });

  it('answers that nothing fits with the reason and the ways out', async () => {
    const plan = planning({ 0: 'infeasible' });

    const { answer } = await planRequest(prepared, plan);

    expect(plan.asked).toEqual(['first-options']);
    expect(answer).toEqual({
      outcome: 'infeasible',
      reason: 'budget-below-travel',
      relaxations: [{ relax: 'time-budget', addSeconds: 600 }],
    });
  });

  it('another number asks for that one option', async () => {
    const further = prepare({ optionNumber: 4 });
    const plan = planning({ 4: accepted(routeThrough(further, ['oak'], 4)) });

    const { answer } = await planRequest(further, plan);

    expect(plan.asked).toEqual([4]);
    expect(numbers(answer)).toEqual([4]);
    expect(routeRequestAnswerSchema.safeParse(answer).success).toBe(true);
  });

  it('answers a number with no option as the planner does', async () => {
    const further = prepare({ optionNumber: 7 });

    expect((await planRequest(further, planning({}))).answer).toEqual({
      outcome: 'no-further-option',
    });
    expect((await planRequest(further, planning({ 7: 'infeasible' }))).answer.outcome).toBe(
      'infeasible',
    );
  });

  it('leaves out a rejected option and answers the others, renumbering nothing', async () => {
    const plan = planning({ 0: broken(0), 1: option(1, ['gallery']), 2: option(2, ['oak']) });

    const { answer, rejected } = await planRequest(prepared, plan);

    expect(numbers(answer)).toEqual([1, 2]);
    expect(rejected).toEqual([{ optionNumber: 0, reasons: ['outside-opening-hours'] }]);
    expect(routeRequestAnswerSchema.safeParse(answer).success).toBe(true);
  });

  it('answers the options before a rejected one: the answer has no gap', async () => {
    const plan = planning({ 0: option(0, ['fountain']), 1: broken(1), 2: option(2, ['oak']) });

    const { answer, rejected } = await planRequest(prepared, plan);

    expect(numbers(answer)).toEqual([0]);
    expect(rejected).toEqual([{ optionNumber: 1, reasons: ['outside-opening-hours'] }]);
    // Option 2 was planned in the same run, and cannot be answered after the gap.
    expect(plan.asked).toEqual(['first-options']);
  });

  it('answers that nothing fits when every option was rejected', async () => {
    const plan = planning({ 0: broken(0), 1: broken(1), 2: broken(2) });

    const { answer, rejected } = await planRequest(prepared, plan);

    expect(answer).toEqual({ outcome: 'infeasible', reason: 'nothing-fits', relaxations: [] });
    expect(rejected.map((one) => one.optionNumber)).toEqual([0, 1, 2]);
  });

  it('answers a single further option that was rejected as "no further option"', async () => {
    const further = prepare({ optionNumber: 3 });

    const { answer, rejected } = await planRequest(further, planning({ 3: broken(3) }));

    expect(answer).toEqual({ outcome: 'no-further-option' });
    expect(rejected).toEqual([{ optionNumber: 3, reasons: ['outside-opening-hours'] }]);
  });
});

describe('the Places of an answer', () => {
  const prepared = prepare();

  it('are those the offered Routes name — of every stop and of every Break — once each, in ascending order of identifier', () => {
    const answer = {
      outcome: 'options' as const,
      routes: [
        { route: routeThrough(prepared, ['oak', 'fountain', breakIdAt('cafe')]), legLines: [] },
        { route: routeThrough(prepared, ['gallery', 'fountain'], 1), legLines: [] },
      ],
    };
    const places = placesOfAnswer(prepared, answer);

    expect(places.map((place) => place.placeId)).toEqual(['cafe', 'fountain', 'gallery', 'oak']);
    // Where a Break is taken is told beside them, by the identifier its stop carries.
    expect(breaksOfAnswer(answer)).toEqual([{ breakId: breakIdAt('cafe'), placeId: 'cafe' }]);
    expect(breaksOfAnswer({ outcome: 'no-further-option' })).toEqual([]);
    expect(places[2]).toEqual({
      placeId: 'gallery',
      kindId: 'sight',
      role: 'stop',
      experience: 'inside',
      status: 'open',
      location: town.places.find((place) => place.placeId === 'gallery')?.location,
      names: [{ locale: 'en', name: 'The gallery' }],
    });
  });

  it('are none where no Route is offered', () => {
    expect(placesOfAnswer(prepared, { outcome: 'no-further-option' })).toEqual([]);
  });
});

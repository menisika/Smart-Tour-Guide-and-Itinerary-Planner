import { Logger } from '@nestjs/common';
import {
  type PlanningProblem,
  type RouteResponse,
  routeResponseSchema,
} from '@promenade/contracts';
import { currentPlannerConfig } from '@promenade/planner/config';
import { computeSparseMatrix, writeMatrix } from '@promenade/routing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import type { UnitOfWork } from '../../../platform/database/index.ts';
import { ApiError } from '../../../platform/http/index.ts';
import { PlannerPool, PlannerPoolBusyError } from '../../../platform/planner-pool/index.ts';
import { LoadedCities, loadCity } from './loaded-cities.ts';
import type { Plan } from './offer-routes.ts';
import { PlanningService } from './planning.service.ts';
import { defaultPlanningSettings, type PlanningSettings } from './planning.settings.ts';
import { rebuildOption } from './rebuild-option.ts';
import type { RouteRequestStore } from './route-request.store.ts';
import { breakingPlannerPool } from './testing/breaking-planner.ts';
import {
  CostlyRequestsDouble,
  guest,
  routeRequest,
  StoredRequestsDouble,
} from './testing/requests.ts';
import { PlacesDouble, publishedTown, TOWN_ID, TUESDAY_MORNING } from './testing/town.ts';
import { photosDouble } from './testing/photos.ts';
import { poolOfPlan } from './testing/pool-of-plan.ts';

/** The real pool: every Route below is planned and verified in a thread, as in production. */
const pool = new PlannerPool({ size: 1, queueLength: 8, timeoutSeconds: 60 });

afterAll(async () => {
  await pool.close();
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Stage {
  readonly planning: PlanningService;
  readonly places: PlacesDouble;
  readonly cities: LoadedCities;
  readonly costly: CostlyRequestsDouble;
  readonly requests: StoredRequestsDouble;
  readonly clock: { now: number; reads: number };
}

function stage(
  options: {
    /** A pool of its own: the threads of a deliberately broken planner. */
    readonly pool?: PlannerPool;
    readonly plan?: Plan;
    readonly settings?: PlanningSettings;
    readonly places?: PlacesDouble;
    readonly photos?: ReturnType<typeof photosDouble>;
  } = {},
): Stage {
  const places = options.places ?? new PlacesDouble();
  const cities = new LoadedCities(places);
  const costly = new CostlyRequestsDouble();
  const requests = new StoredRequestsDouble();
  const clock = { now: TUESDAY_MORNING + 5, reads: 0 };
  const planning = new PlanningService(
    cities,
    options.pool ?? (options.plan === undefined ? pool : poolOfPlan(options.plan)),
    requests.store as unknown as RouteRequestStore,
    requests.unitOfWork as unknown as UnitOfWork,
    costly,
    options.settings ?? defaultPlanningSettings,
    () => {
      clock.reads += 1;
      return clock.now;
    },
    options.photos ?? photosDouble(),
  );
  return { planning, places, cities, costly, requests, clock };
}

async function refusal(answer: Promise<unknown>): Promise<string> {
  try {
    await answer;
  } catch (error) {
    if (error instanceof ApiError) return error.code;
    throw error;
  }
  return 'answered';
}

function optionNumbers(response: RouteResponse): number[] {
  return response.answer.outcome === 'options'
    ? response.answer.routes.map(({ route }) => route.optionNumber)
    : [];
}

/**
 * A test here waits for a cold thread of the planner pool, as those of
 * `planner-pool.test.ts` do (#67): from sources Node.js strips the types of
 * the planner, the verifier and `contracts` in every new thread, which is CPU
 * time that grows with the load. Measured on 13 December 2026: under 0.7 s on
 * a quiet machine, up to 3.7 s at a load average of 33 to 44 on 14 cores, and
 * past the default five seconds on a busier one. The budget is about eight
 * times the slowest measured run; a hang still fails.
 */
vi.setConfig({ testTimeout: 30_000 });

describe('a Route request answered', () => {
  it('gets verified options, each leg with its walking line, and the Places they name', async () => {
    const { planning } = stage();

    const response = await planning.requestRoutes(routeRequest(), guest);

    expect(routeResponseSchema.safeParse(response).error).toBeUndefined();
    expect(response.versions).toEqual({
      cityVersion: { cityId: TOWN_ID, versionId: 'town-1' },
      scoreVersions: ['fallback-1'],
      plannerConfigId: currentPlannerConfig.id,
    });
    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    expect(response.answer.routes.length).toBeGreaterThanOrEqual(2);
    for (const { route, legLines } of response.answer.routes) {
      expect(legLines).toHaveLength(route.stops.length + 1);
      expect(route.stops.length).toBeGreaterThan(0);
    }
    const named = new Set(
      response.answer.routes.flatMap(({ route }) =>
        route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
      ),
    );
    expect(response.places.map((place) => place.placeId)).toEqual([...named].sort());
  });

  it('gives identical options for the same request, ten times over (RTE-8)', async () => {
    const { planning } = stage();
    const first = await planning.requestRoutes(routeRequest(), guest);

    for (let run = 1; run < 10; run += 1) {
      const again = await planning.requestRoutes(routeRequest(), guest);

      expect(JSON.stringify([again.answer, again.places, again.versions, again.startAt])).toBe(
        JSON.stringify([first.answer, first.places, first.versions, first.startAt]),
      );
      expect(again.requestId).not.toBe(first.requestId);
    }
  });

  it('answers one further option for another number, the same Route as among the first', async () => {
    const { planning } = stage();
    const first = await planning.requestRoutes(routeRequest(), guest);

    const second = await planning.requestRoutes(routeRequest({ optionNumber: 1 }), guest);

    if (first.answer.outcome !== 'options' || second.answer.outcome !== 'options') {
      throw new Error('The town has Routes.');
    }
    expect(second.answer.routes).toEqual([first.answer.routes[1]]);
  });

  it('answers "no further option" for a number beyond the options there are', async () => {
    const { planning, requests } = stage();

    const response = await planning.requestRoutes(routeRequest({ optionNumber: 1000 }), guest);

    expect(response.answer).toEqual({ outcome: 'no-further-option' });
    expect(response.places).toEqual([]);
    expect(requests.stored[0]?.outcome).toBe('no-further-option');
  });

  it('answers that nothing fits, with what to relax, when the time is shorter than the walk', async () => {
    const { planning, requests } = stage();

    const response = await planning.requestRoutes(routeRequest({ durationSeconds: 300 }), guest);

    expect(response.answer.outcome).toBe('infeasible');
    if (response.answer.outcome !== 'infeasible') return;
    expect(response.answer.reason).toBe('budget-below-travel');
    expect(response.answer.relaxations[0]?.relax).toBe('time-budget');
    // A request with no Route is stored and counted like any other.
    expect(requests.stored[0]).toMatchObject({ outcome: 'infeasible', routes: [] });
  });

  it('names an amount of time that gives a Route when the request is sent again with it', async () => {
    const { planning } = stage();
    const short = await planning.requestRoutes(routeRequest({ durationSeconds: 300 }), guest);
    if (short.answer.outcome !== 'infeasible') throw new Error('Five minutes hold no Route.');
    const [more] = short.answer.relaxations;
    if (more?.relax !== 'time-budget') throw new Error('The way out is more time.');

    const longer = await planning.requestRoutes(
      routeRequest({ durationSeconds: 300 + more.addSeconds }),
      guest,
    );
    const almost = await planning.requestRoutes(
      routeRequest({ durationSeconds: 300 + more.addSeconds - 1 }),
      guest,
    );

    expect(longer.answer.outcome).toBe('options');
    expect(almost.answer.outcome).toBe('infeasible');
  });

  it('reads "now" once from the clock of the server, in whole seconds, and answers it', async () => {
    const { planning, clock, requests } = stage();
    clock.now = TUESDAY_MORNING + 1234;

    const response = await planning.requestRoutes(routeRequest({ when: { kind: 'now' } }), guest);

    expect(response.startAt).toBe(TUESDAY_MORNING + 1234);
    expect(requests.stored[0]?.startAt).toBe(TUESDAY_MORNING + 1234);
    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    expect(response.answer.routes[0]?.route.startAt).toBe(TUESDAY_MORNING + 1234);
    // Once for the start, once for the check of the Places.
    expect(clock.reads).toBe(2);
  });

  it('plans a Break where the person asks for one, at a Place a Break is taken at', async () => {
    const { planning } = stage();

    const response = await planning.requestRoutes(
      routeRequest({ break: 'requested', durationSeconds: 5400 }),
      guest,
    );

    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    for (const { route, legLines } of response.answer.routes) {
      expect(route.stops.filter((stop) => stop.type === 'break')).toHaveLength(1);
      expect(legLines).toHaveLength(route.legs.length);
    }
    // The answer says where each Break is taken, and holds that Place among its Places.
    const taken = response.answer.routes.flatMap(({ route }) =>
      route.stops.flatMap((stop) => (stop.type === 'break' ? [stop.breakId] : [])),
    );
    expect(response.breaks.map(({ breakId }) => breakId)).toEqual([...new Set(taken)].sort());
    const told = new Set(response.places.map((place) => place.placeId));
    for (const { placeId } of response.breaks) expect(told.has(placeId)).toBe(true);
    expect(routeResponseSchema.safeParse(response).success).toBe(true);
  });

  it('plans a request with no Route again over the walking cut-off only when that adds Places (S1.1-12)', async () => {
    let plans = 0;
    const counting = {
      plan: (problem: PlanningProblem) => pool.plan(problem),
      planFirstOptions: (problem: PlanningProblem) => {
        plans += 1;
        return pool.planFirstOptions(problem);
      },
    } as unknown as PlannerPool;
    const { planning } = stage({ pool: counting });

    // Five minutes: the Places walked to in one go lie beyond the budget.
    const short = await planning.requestRoutes(routeRequest({ durationSeconds: 300 }), guest);
    expect(short.answer.outcome).toBe('infeasible');
    expect(plans).toBe(2);

    // Four hours, with a Break no Place of the town gives at the hour asked: every
    // Place walked to in one go is inside the budget already.
    plans = 0;
    const late = await planning.requestRoutes(
      routeRequest({
        durationSeconds: 4 * 3600,
        break: 'requested',
        when: { kind: 'at', startAt: TUESDAY_MORNING - 6 * 3600 },
      }),
      guest,
    );
    expect(late.answer.outcome).toBe('infeasible');
    expect(plans).toBe(1);
  });

  it('says what to relax when the Break that was asked for does not fit', async () => {
    const { planning } = stage();

    const response = await planning.requestRoutes(routeRequest({ break: 'requested' }), guest);

    if (response.answer.outcome !== 'infeasible') throw new Error('Forty minutes hold no Break.');
    expect(response.answer.relaxations.map((one) => one.relax)).toContain('break');
  });
});

describe('a start and a finish the walking cut-off does not join (S1.1-12)', () => {
  /**
   * The town with a cut-off of 250 s: the inn's street node and the far
   * tower's are 520 s apart, and no Place is within the cut-off of both.
   */
  function apartTown(): PlacesDouble {
    const town = publishedTown('town-apart');
    const { graph, matrix } = loadCity(town, 'foot');
    return new PlacesDouble({
      ...town,
      matrix: writeMatrix(computeSparseMatrix(graph, matrix.placeNode, 250)),
    });
  }

  /** A stage over that town whose pool counts the plans of first options. */
  function countingStage(): Stage & { plans: () => number } {
    let plans = 0;
    const counting = {
      plan: (problem: PlanningProblem) => pool.plan(problem),
      planFirstOptions: (problem: PlanningProblem) => {
        plans += 1;
        return pool.planFirstOptions(problem);
      },
    } as unknown as PlannerPool;
    return { ...stage({ pool: counting, places: apartTown() }), plans: () => plans };
  }

  it('has Routes, planned again with the walks from the start and to the finish as far as the budget', async () => {
    const { planning, plans } = countingStage();

    const response = await planning.requestRoutes(routeRequest(), guest);

    expect(routeResponseSchema.safeParse(response).error).toBeUndefined();
    if (response.answer.outcome !== 'options') throw new Error('Forty minutes hold a Route.');
    for (const { route, legLines } of response.answer.routes) {
      // A leg from the start or to the finish may be longer than the cut-off, and has its line.
      expect(legLines).toHaveLength(route.stops.length + 1);
    }
    expect(plans()).toBe(2);
  });

  it('is planned once when the walk between the ends is what it lacks', async () => {
    const { planning, plans } = countingStage();

    // Five minutes: the walk alone takes more.
    const response = await planning.requestRoutes(routeRequest({ durationSeconds: 300 }), guest);

    expect(response.answer).toEqual({ outcome: 'infeasible', reason: 'no-path', relaxations: [] });
    expect(plans()).toBe(1);
  });

  it('keeps the first answer when the second plan has no Route either', async () => {
    const { planning, plans } = countingStage();

    const response = await planning.requestRoutes(routeRequest({ durationSeconds: 1200 }), guest);

    expect(response.answer.outcome).toBe('infeasible');
    expect(plans()).toBe(2);
  });

  it('is planned once where the cut-off joins the ends, in the same town', async () => {
    const { planning, plans } = countingStage();
    const request = routeRequest();

    const response = await planning.requestRoutes({ ...request, finish: request.start }, guest);

    expect(response.answer.outcome).toBe('options');
    expect(plans()).toBe(1);
  });

  it('gives an option rebuilt from the record as it was offered (RTE-8)', async () => {
    const { planning, requests, places } = countingStage();
    await planning.requestRoutes(routeRequest(), guest);
    const [stored] = requests.stored;
    const version = places.published;
    if (stored === undefined || version === null) throw new Error('The request was stored.');

    expect(stored.routes.length).toBeGreaterThan(0);
    for (const offered of stored.routes) {
      const rebuilt = await rebuildOption({
        stored: structuredClone(stored),
        optionNumber: offered.optionNumber,
        version,
        plan: (problem) => pool.plan(problem),
      });

      expect(rebuilt).toEqual({
        kind: 'offered',
        // The same Route and lines; its spare Places are chosen only when it is offered.
        offered: expect.objectContaining({
          route: offered.route,
          legLines: offered.legLines,
        }) as unknown,
      });
    }
  });
});

describe('what is stored with a Route offered (§3.4)', () => {
  it('is the request, the versions, the instant, and every Route with its lines, its check and its Places', async () => {
    const { planning, requests, clock } = stage();
    const request = routeRequest();

    const response = await planning.requestRoutes(request, guest);

    expect(requests.stored).toHaveLength(1);
    const [stored] = requests.stored;
    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    expect(stored).toEqual({
      requestId: response.requestId,
      versions: response.versions,
      request,
      settings: defaultPlanningSettings,
      startAt: TUESDAY_MORNING,
      outcome: 'options',
      // Each Route with the Places and the Breaks the answer showed for it alone.
      routes: response.answer.routes.map(({ route, legLines, travel }) => {
        const breaks = response.breaks.filter(({ breakId }) =>
          route.stops.some((stop) => stop.type === 'break' && stop.breakId === breakId),
        );
        const named = new Set([
          ...route.stops.flatMap((stop) => (stop.type === 'place' ? [stop.placeId] : [])),
          ...breaks.map((taken) => taken.placeId),
        ]);
        return {
          optionNumber: route.optionNumber,
          route,
          legLines,
          checkedAt: clock.now,
          places: response.places.filter((place) => named.has(place.placeId)),
          breaks,
          // What its edits are computed with, as it was offered (S1.2-02).
          travel,
        };
      }),
      timings: {
        prepareMillis: expect.any(Number) as number,
        planMillis: expect.any(Number) as number,
        totalMillis: expect.any(Number) as number,
      },
    });
    expect(response.checkedAt).toBe(clock.now);
    expect(await planning.storedRouteRequest(response.requestId)).toEqual(stored);
    expect(await planning.storedRouteRequest('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('names every Place of the answer, of each Route and of its spare ones with the photograph the base holds for it (S1.11-01)', async () => {
    const photo = (placeId: string) => ({
      url: `https://photos.promenade.test/${placeId}-330.jpg`,
      largeUrl: `https://photos.promenade.test/${placeId}-1280.jpg`,
      author: 'A. Photographer',
      licence: 'CC BY-SA 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      sourcePage: `https://photos.promenade.test/File:${placeId}.jpg`,
    });
    const first = stage();
    const plain = await first.planning.requestRoutes(routeRequest(), guest);
    if (plain.answer.outcome !== 'options') throw new Error('The town has Routes.');
    // Every other Place of the answer and of the spare ones has a photograph; the rest none.
    const everyId = [
      ...plain.places.map((place) => place.placeId),
      ...plain.answer.routes.flatMap((offered) =>
        (offered.travel?.spares ?? []).map((place) => place.placeId),
      ),
    ].sort();
    const photographed = new Map(
      [...new Set(everyId)].filter((_, index) => index % 2 === 0).map((id) => [id, photo(id)]),
    );
    const photos = photosDouble(photographed);
    const { planning, requests } = stage({ photos });

    const response = await planning.requestRoutes(routeRequest(), guest);

    expect(routeResponseSchema.safeParse(response).error).toBeUndefined();
    if (response.answer.outcome !== 'options') throw new Error('The town has Routes.');
    const shown = [
      ...response.places,
      ...response.answer.routes.flatMap((offered) => offered.travel?.spares ?? []),
      ...requests.stored.flatMap((stored) =>
        stored.routes.flatMap((offered) => [
          ...(offered.places ?? []),
          ...(offered.travel?.spares ?? []),
        ]),
      ),
    ];
    expect(shown.length).toBeGreaterThan(photographed.size);
    for (const place of shown) expect(place.photo).toEqual(photographed.get(place.placeId));
    // The photographs are read once for the answer, never in the planner's thread.
    expect(photos.asked).toHaveLength(1);
    // Taken away, the photographs leave the Routes as they were.
    expect(response.answer.routes.map(({ route }) => route)).toEqual(
      plain.answer.routes.map(({ route }) => route),
    );
  });

  it('does not say who asked', async () => {
    const { planning, requests } = stage();

    await planning.requestRoutes(routeRequest(), {
      personId: 'person-7',
      networkAddress: '192.0.2.7',
    });

    const written = JSON.stringify(requests.stored);
    expect(written).not.toContain('person-7');
    expect(written).not.toContain('192.0.2');
  });

  it('is enough to rebuild the same option, with nothing else read but the files of the version', async () => {
    const { planning, requests, places } = stage();
    const response = await planning.requestRoutes(routeRequest({ when: { kind: 'now' } }), guest);
    const [stored] = requests.stored;
    const version = places.published;
    if (stored === undefined || version === null) throw new Error('The request was stored.');
    // The town moves on, and so does the clock: neither is asked again.
    places.published = publishedTown('town-2', (listed) => listed.slice(0, 3));

    for (const offered of stored.routes) {
      const rebuilt = await rebuildOption({
        stored: structuredClone(stored),
        optionNumber: offered.optionNumber,
        version,
        plan: (problem) => pool.plan(problem),
      });

      expect(rebuilt).toEqual({
        kind: 'offered',
        // The same Route and lines; its spare Places are chosen only when it is offered.
        offered: expect.objectContaining({
          route: offered.route,
          legLines: offered.legLines,
        }) as unknown,
      });
    }
    expect(stored.routes.length).toBe(optionNumbers(response).length);
    expect(stored.routes.length).toBeGreaterThan(0);
  });

  it('is rebuilt with the settings it was planned with, whatever they are today', async () => {
    // A slower relaxed pace than the settings of today give: the record holds it.
    const settings: PlanningSettings = {
      ...defaultPlanningSettings,
      pacePercents: { ...defaultPlanningSettings.pacePercents, relaxed: 160 },
    };
    const { planning, requests, places } = stage({ settings });
    const slow = routeRequest({
      members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'relaxed' }],
    });
    await planning.requestRoutes(slow, guest);
    const [stored] = requests.stored;
    const version = places.published;
    if (stored === undefined || version === null) throw new Error('The request was stored.');

    expect(stored.settings).toEqual(settings);
    expect(stored.routes.length).toBeGreaterThan(0);
    for (const offered of stored.routes) {
      const rebuilt = await rebuildOption({
        stored,
        optionNumber: offered.optionNumber,
        version,
        plan: (problem) => pool.plan(problem),
      });
      expect(rebuilt).toEqual({
        kind: 'offered',
        // The same Route and lines; its spare Places are chosen only when it is offered.
        offered: expect.objectContaining({
          route: offered.route,
          legLines: offered.legLines,
        }) as unknown,
      });
      // With the settings of today the same record gives another schedule.
      const today = await rebuildOption({
        stored: { ...stored, settings: defaultPlanningSettings },
        optionNumber: offered.optionNumber,
        version,
        plan: (problem) => pool.plan(problem),
      });
      expect(today).not.toEqual(rebuilt);
    }
  });

  it('is not rebuilt from the files of another version', async () => {
    const { planning, requests } = stage();
    await planning.requestRoutes(routeRequest(), guest);
    const [stored] = requests.stored;
    if (stored === undefined) throw new Error('The request was stored.');

    expect(() =>
      rebuildOption({
        stored,
        optionNumber: 0,
        version: publishedTown('town-2'),
        plan: (problem) => pool.plan(problem),
      }),
    ).toThrow(/planned on the version town-1/);
  });
});

describe('the count of Route requests (ADR-0028, point 3)', () => {
  it('is checked before planning and counted in the unit of work that stores the request', async () => {
    const { planning, costly, requests } = stage();

    await planning.requestRoutes(routeRequest(), guest);

    expect(costly.calls).toEqual(['check route-request', 'count route-request']);
    expect(costly.callers).toEqual([guest, guest]);
    expect(requests.opened).toBe(1);
  });

  it('refuses a caller at the limit before anything is planned, stored or counted', async () => {
    const plan = vi.fn<Plan>();
    const { planning, costly, requests, places } = stage({ plan });
    costly.refuseCheck = new ApiError('request.too-many', 'Too many Route requests.', {
      retryAfterSeconds: 60,
    });

    expect(await refusal(planning.requestRoutes(routeRequest(), guest))).toBe('request.too-many');

    expect(plan).not.toHaveBeenCalled();
    expect(places.cityReads).toBe(0);
    expect(costly.calls).toEqual(['check route-request']);
    expect(requests.opened).toBe(0);
  });

  it('stores nothing when the count refuses the request in the unit of work', async () => {
    const { planning, costly, requests } = stage();
    costly.refuseCount = new ApiError('request.too-many', 'Too many Route requests.', {
      retryAfterSeconds: 60,
    });

    expect(await refusal(planning.requestRoutes(routeRequest(), guest))).toBe('request.too-many');

    expect(requests.stored).toEqual([]);
  });

  it('does not count a request that is refused or fails', async () => {
    const { planning, costly, requests } = stage();

    expect(
      await refusal(planning.requestRoutes(routeRequest({ cityId: 'another-town' }), guest)),
    ).toBe('planning.city-not-published');
    expect(
      await refusal(planning.requestRoutes(routeRequest({ pinnedPlaceIds: ['nowhere'] }), guest)),
    ).toBe('planning.unknown-place');

    expect(costly.calls).toEqual(['check route-request', 'check route-request']);
    expect(requests.opened).toBe(0);
  });

  it('passes on "server busy" of the planner pool, and counts nothing', async () => {
    const { planning, costly, requests } = stage({
      plan: () => Promise.reject(new PlannerPoolBusyError()),
    });

    expect(await refusal(planning.requestRoutes(routeRequest(), guest))).toBe('server.busy');

    expect(costly.calls).toEqual(['check route-request']);
    expect(requests.opened).toBe(0);
  });
});

describe('the published version when the Routes are built (RTE-12)', () => {
  it('plans again on a version published while the request was being planned', async () => {
    const places = new PlacesDouble();
    const { planning, cities, requests } = stage({ places });
    // The fountain is gone from the next version, published while the first plan runs.
    let asked = 0;
    places.onVersionAsked = () => {
      asked += 1;
      if (asked === 1) {
        places.published = publishedTown('town-2', (listed) =>
          listed.filter((one) => one.placeId !== 'fountain'),
        );
      }
    };

    const response = await planning.requestRoutes(routeRequest(), guest);

    expect(response.versions.cityVersion.versionId).toBe('town-2');
    expect(response.places.map((place) => place.placeId)).not.toContain('fountain');
    expect(requests.stored[0]?.versions.cityVersion.versionId).toBe('town-2');
    expect(requests.stored).toHaveLength(1);
    // The old version is let go.
    expect(cities.heldVersions()).toEqual([`foot ${TOWN_ID} town-2`]);
  });

  it('answers "server busy" rather than an old version when the city is published anew every time', async () => {
    const places = new PlacesDouble();
    const { planning, costly, requests } = stage({ places });
    let version = 1;
    places.onVersionAsked = () => {
      version += 1;
      places.published = publishedTown(`town-${version}`);
    };

    expect(await refusal(planning.requestRoutes(routeRequest(), guest))).toBe('server.busy');

    expect(version).toBe(1 + defaultPlanningSettings.plansPerRequest);
    expect(requests.stored).toEqual([]);
    expect(costly.calls).toEqual(['check route-request']);
  });

  it('answers that the city is not published when its version is withdrawn meanwhile', async () => {
    const places = new PlacesDouble();
    const { planning } = stage({ places });
    places.onVersionAsked = () => {
      places.published = null;
    };

    expect(await refusal(planning.requestRoutes(routeRequest(), guest))).toBe(
      'planning.city-not-published',
    );
  });
});

describe('a Route the verifier rejects (RTE-6)', () => {
  /** The real pool, with the verifier's verdict on one option replaced by a rejection. */
  const rejecting =
    (...broken: number[]): Plan =>
    async (problem) => {
      const checked = await pool.plan(problem);
      if (checked.answer.outcome !== 'route' || !broken.includes(problem.optionNumber)) {
        return checked;
      }
      return {
        answer: checked.answer,
        violations: [
          {
            code: 'over-time-budget',
            stopIndex: null,
            candidateId: null,
            seconds: 60,
            dealbreaker: null,
          },
        ],
      };
    };

  it('is never answered and never stored, and the other options are', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const whole = await stage().planning.requestRoutes(routeRequest(), guest);
    const { planning, requests } = stage({ plan: rejecting(1) });

    const response = await planning.requestRoutes(routeRequest(), guest);

    expect(optionNumbers(whole).length).toBeGreaterThanOrEqual(2);
    expect(optionNumbers(response)).toEqual([0]);
    expect(requests.stored[0]?.routes.map((route) => route.optionNumber)).toEqual([0]);
    expect(routeResponseSchema.safeParse(response).success).toBe(true);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('is logged as an incident: the request, the option and the codes, and no coordinate', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { planning } = stage({ plan: rejecting(0, 1, 2) });

    const response = await planning.requestRoutes(routeRequest(), guest);

    expect(response.answer).toEqual({
      outcome: 'infeasible',
      reason: 'nothing-fits',
      relaxations: [],
    });
    const [line] = error.mock.calls[0] ?? [];
    expect(JSON.parse(String(line))).toEqual({
      incident: 'planned-route-not-offered',
      requestId: response.requestId,
      cityId: TOWN_ID,
      cityVersionId: 'town-1',
      plannerConfigId: currentPlannerConfig.id,
      options: [
        { optionNumber: 0, reasons: ['over-time-budget'] },
        { optionNumber: 1, reasons: ['over-time-budget'] },
        { optionNumber: 2, reasons: ['over-time-budget'] },
      ],
    });
    // Nothing with a decimal point: no coordinate is written to a log.
    expect(String(line)).not.toMatch(/\d\.\d/);
  });

  it('of a deliberately broken planner is caught by the verifier in the thread and never answered', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const breaking = breakingPlannerPool([0, 1, 2]);
    try {
      const { planning, requests } = stage({ pool: breaking });

      const response = await planning.requestRoutes(routeRequest(), guest);

      expect(response.answer).toEqual({
        outcome: 'infeasible',
        reason: 'nothing-fits',
        relaxations: [],
      });
      expect(requests.stored[0]?.routes).toEqual([]);
      const [line] = error.mock.calls[0] ?? [];
      const incident = JSON.parse(String(line)) as { options: { reasons: string[] }[] };
      expect(incident.options).toHaveLength(3);
      for (const option of incident.options) expect(option.reasons).toContain('leg-time-mismatch');
    } finally {
      await breaking.close();
    }
  });

  it('logs nothing when every Route is accepted', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await stage().planning.requestRoutes(routeRequest(), guest);

    expect(error).not.toHaveBeenCalled();
  });
});

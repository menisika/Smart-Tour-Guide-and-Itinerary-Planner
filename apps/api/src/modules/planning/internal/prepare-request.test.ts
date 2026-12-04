import {
  candidateNode,
  FINISH_NODE,
  planningProblemSchema,
  type RequestMember,
  type RouteRequest,
  START_NODE,
} from '@promenade/contracts';
import { bufferSecondsOf, currentPlannerConfig } from '@promenade/planner/config';
import { computeSparseMatrix, writeMatrix } from '@promenade/routing';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../platform/http/index.ts';
import { loadCity } from './loaded-cities.ts';
import { defaultPlanningSettings } from './planning.settings.ts';
import {
  breakIdAt,
  plansEndsApartAgain,
  type PreparedRequest,
  prepareRequest,
} from './prepare-request.ts';
import { routeRequest } from './testing/requests.ts';
import {
  daily,
  nodeOfPlace,
  onTheStreet,
  publishedTown,
  STREET_NODES,
  TOWN_ID,
  TUESDAY_MORNING,
} from './testing/town.ts';

const town = publishedTown();
const city = loadCity(town, 'foot');

function prepare(
  change: Partial<RouteRequest> = {},
  over: Partial<Parameters<typeof prepareRequest>[0]> = {},
): PreparedRequest {
  const request = routeRequest(change);
  return prepareRequest({
    request,
    startAt: request.when.kind === 'at' ? request.when.startAt : TUESDAY_MORNING,
    city,
    settings: defaultPlanningSettings,
    config: currentPlannerConfig,
    ...over,
  });
}

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof ApiError) return error.code;
    throw error;
  }
  return 'accepted';
}

function candidateIds(prepared: PreparedRequest): string[] {
  return prepared.problem.candidates.map((candidate) =>
    candidate.type === 'place' ? candidate.placeId : candidate.breakId,
  );
}

/** Seconds from the start to a candidate, as the problem states them. */
function fromStart(prepared: PreparedRequest, id: string): number | null {
  const index = candidateIds(prepared).indexOf(id);
  return prepared.problem.travel.seconds[START_NODE]?.[candidateNode(index)] ?? null;
}

/** Seconds from a candidate to the finish, as the problem states them. */
function toFinish(prepared: PreparedRequest, id: string): number | null {
  const index = candidateIds(prepared).indexOf(id);
  return prepared.problem.travel.seconds[candidateNode(index)]?.[FINISH_NODE] ?? null;
}

describe('a Route request turned into a planning problem', () => {
  it('is a problem the contract accepts, over the published version of the city', () => {
    const { problem } = prepare();

    expect(planningProblemSchema.safeParse(problem).error).toBeUndefined();
    expect(problem.versions).toEqual({
      cityVersion: { cityId: TOWN_ID, versionId: 'town-1' },
      scoreVersions: ['fallback-1'],
      plannerConfigId: currentPlannerConfig.id,
    });
    expect(problem.startAt).toBe(TUESDAY_MORNING);
    expect(problem.timeBudgetSeconds).toBe(2400);
  });

  it("names the planner's current configuration and takes the buffer from it", () => {
    const { problem } = prepare({ durationSeconds: 5000 });

    expect(problem.versions.plannerConfigId).toBe(currentPlannerConfig.id);
    expect(problem.bufferSeconds).toBe(bufferSecondsOf(currentPlannerConfig, 5000));
  });

  it('requires a Break only when the person asked for one', () => {
    expect(prepare({ break: 'auto' }).problem.break).toEqual({ required: false });
    // A long Outing is not a request for a Break: the planner adds that one itself.
    expect(prepare({ break: 'auto', durationSeconds: 40_000 }).problem.break.required).toBe(false);
    expect(prepare({ break: 'requested' }).problem.break).toEqual({ required: true });
  });

  describe('the Break of a person who likes food (S1.1-11)', () => {
    const likesFood = (attitude: 'like' | 'dislike' = 'like'): RequestMember => ({
      memberId: 'member-1',
      interests: [{ themeId: 'food', attitude }],
      dealbreakers: [],
      pace: 'normal',
    });
    const neutral: RequestMember = {
      memberId: 'member-2',
      interests: [],
      dealbreakers: [],
      pace: 'normal',
    };
    const hourAndHalf = 90 * 60;

    it('a request of an hour and a half by a person who likes food wants a Break; the same request by a person who does not, has none', () => {
      expect(
        prepare({ durationSeconds: hourAndHalf, members: [likesFood()] }).problem.break,
      ).toEqual({ required: false, wanted: true });
      expect(prepare({ durationSeconds: hourAndHalf, members: [neutral] }).problem.break).toEqual({
        required: false,
      });
      expect(
        prepare({ durationSeconds: hourAndHalf, members: [likesFood('dislike')] }).problem.break,
      ).toEqual({ required: false });
    });

    it('is had by the whole Party when one member likes food', () => {
      expect(
        prepare({ durationSeconds: hourAndHalf, members: [neutral, likesFood()] }).problem.break,
      ).toEqual({ required: false, wanted: true });
    });

    it('is not had on a shorter Outing, nor where no Break option is within reach', () => {
      expect(
        prepare({ durationSeconds: hourAndHalf - 1, members: [likesFood()] }).problem.break,
      ).toEqual({ required: false });
      const noBreaks = { ...defaultPlanningSettings.breaks, kindIds: [] };
      expect(
        prepare(
          { durationSeconds: hourAndHalf, members: [likesFood()] },
          { settings: { ...defaultPlanningSettings, breaks: noBreaks } },
        ).problem.break,
      ).toEqual({ required: false });
    });

    it('follows the settings: another theme, another length, none at all, or settings stored before it', () => {
      const breaks = defaultPlanningSettings.breaks;
      const request = { durationSeconds: hourAndHalf, members: [likesFood()] };
      const withBreaks = (changed: typeof breaks) => ({
        settings: { ...defaultPlanningSettings, breaks: changed },
      });

      expect(
        prepare(request, withBreaks({ ...breaks, forTheme: { themeId: 'art', fromSeconds: 60 } }))
          .problem.break.wanted,
      ).toBeUndefined();
      expect(
        prepare(
          { ...request, durationSeconds: 3600 },
          withBreaks({ ...breaks, forTheme: { themeId: 'food', fromSeconds: 3600 } }),
        ).problem.break.wanted,
      ).toBe(true);
      expect(
        prepare(request, withBreaks({ ...breaks, forTheme: null })).problem.break.wanted,
      ).toBeUndefined();
      const { forTheme: _left, ...storedBefore } = breaks;
      expect(prepare(request, withBreaks(storedBefore)).problem.break.wanted).toBeUndefined();
    });
  });

  it('gives the same problem for the same request, instant, version and configuration', () => {
    expect(JSON.stringify(prepare().problem)).toBe(JSON.stringify(prepare().problem));
  });

  it('states the Profile of a member as weights, Dealbreakers and a pace', () => {
    const { problem } = prepare({
      members: [
        {
          memberId: 'member-1',
          interests: [
            { themeId: 'art', attitude: 'like' },
            { themeId: 'food', attitude: 'dislike' },
          ],
          dealbreakers: ['no-alcohol'],
          pace: 'relaxed',
        },
      ],
    });

    expect(problem.party.members).toEqual([
      {
        memberId: 'member-1',
        themeWeights: [
          { themeId: 'art', value: defaultPlanningSettings.themeWeights.like },
          { themeId: 'food', value: defaultPlanningSettings.themeWeights.dislike },
        ],
        dealbreakers: ['no-alcohol'],
        pacePercent: defaultPlanningSettings.pacePercents.relaxed,
      },
    ]);
  });
});

describe('what the wire request allows and the planning problem does not', () => {
  it('a member listed twice is answered with planning.invalid-request, never as an unexpected error', () => {
    const member: RequestMember = {
      memberId: 'member-1',
      interests: [],
      dealbreakers: [],
      pace: 'normal',
    };

    expect(codeOf(() => prepare({ members: [member, { ...member, pace: 'brisk' }] }))).toBe(
      'planning.invalid-request',
    );
  });

  it('a Dealbreaker listed twice is folded into one, and the problem is accepted', () => {
    const { problem } = prepare({
      members: [
        {
          memberId: 'member-1',
          interests: [],
          dealbreakers: ['no-stairs', 'no-alcohol', 'no-stairs'],
          pace: 'normal',
        },
      ],
    });

    expect(problem.party.members[0]?.dealbreakers).toEqual(['no-stairs', 'no-alcohol']);
    expect(planningProblemSchema.safeParse(problem).success).toBe(true);
  });

  it('a Place pinned twice is pinned once', () => {
    const { problem } = prepare({ pinnedPlaceIds: ['oak', 'fountain', 'oak'] });

    expect(problem.pinnedPlaceIds).toEqual(['oak', 'fountain']);
    expect(planningProblemSchema.safeParse(problem).success).toBe(true);
  });

  it('refuses a request that pins more Places than the limit of the preselection', () => {
    const tight = {
      ...currentPlannerConfig,
      preselection: { ...currentPlannerConfig.preselection, limit: 2 },
    };

    expect(codeOf(() => prepare({ pinnedPlaceIds: ['oak', 'fountain'] }, { config: tight }))).toBe(
      'accepted',
    );
    expect(
      codeOf(() => prepare({ pinnedPlaceIds: ['oak', 'fountain', 'gallery'] }, { config: tight })),
    ).toBe('planning.invalid-request');
    // Counted after folding: the same Place three times is one pin.
    expect(
      codeOf(() => prepare({ pinnedPlaceIds: ['oak', 'oak', 'oak'] }, { config: tight })),
    ).toBe('accepted');
  });

  it('refuses a pinned Place the version does not hold with planning.unknown-place', () => {
    expect(codeOf(() => prepare({ pinnedPlaceIds: ['no-such-place'] }))).toBe(
      'planning.unknown-place',
    );
  });

  it('refuses a pinned Place whose kind is no stop of a Route', () => {
    expect(codeOf(() => prepare({ pinnedPlaceIds: ['inn'] }))).toBe('planning.invalid-request');
  });

  it('refuses an Outing that ends later than a date can be written', () => {
    expect(
      codeOf(() =>
        prepare({ when: { kind: 'at', startAt: 253_402_300_000 }, durationSeconds: 86_400 }),
      ),
    ).toBe('planning.invalid-request');
  });
});

describe('the start and the finish', () => {
  it('a point picked on the map is routed from as picked', () => {
    const prepared = prepare({ start: { kind: 'point', ...onTheStreet(300) } });

    expect(prepared.startNode).toBe(3);
  });

  it('a cell is routed from its centre (invariant 8 of §3.6)', () => {
    const centre = onTheStreet(510);
    const prepared = prepare({
      start: {
        kind: 'cell',
        centerLatitude: centre.latitude,
        centerLongitude: centre.longitude,
        sizeMeters: 120,
      },
    });

    expect(prepared.startNode).toBe(5);
  });

  it('a point on a Place is snapped to the node of the Place', () => {
    const oak = town.places.find((place) => place.placeId === 'oak');
    if (oak === undefined) throw new Error('The town has an oak.');

    const prepared = prepare({ finish: { kind: 'point', ...oak.location } });

    expect(prepared.finishNode).toBe(nodeOfPlace(town, 'oak'));
    // Nothing to walk from the oak to the finish.
    const index = candidateIds(prepared).indexOf('oak');
    expect(prepared.problem.travel.seconds[candidateNode(index)]?.[FINISH_NODE]).toBe(0);
  });

  it('a point beside a Place off the streets is snapped to a street, not to that Place', () => {
    const apart = town.places.find((place) => place.placeId === 'apart');
    if (apart === undefined) throw new Error('The town has a Place off the streets.');
    const wide = { ...defaultPlanningSettings, snapLimitMeters: 100_000 };

    const prepared = prepare({ start: { kind: 'point', ...apart.location } }, { settings: wide });

    expect(prepared.startNode).not.toBe(nodeOfPlace(town, 'apart'));
    expect(prepared.startNode).toBeLessThan(STREET_NODES + town.places.length);
    expect(city.graph.firstOut[prepared.startNode + 1]).toBeGreaterThan(
      city.graph.firstOut[prepared.startNode] ?? 0,
    );
  });

  it('refuses a start or a finish with no street of the city within the snap limit', () => {
    const away = { kind: 'point', latitude: 1.02, longitude: 2.001 } as const;

    expect(codeOf(() => prepare({ start: away }))).toBe('planning.outside-any-city');
    expect(codeOf(() => prepare({ finish: away }))).toBe('planning.outside-any-city');
  });

  it('walks to a finish beyond the walking cut-off of the city as far as the budget, and leaves one beyond it to the planner as "no path"', () => {
    const short = publishedTown('town-short-cut-off');
    const near = loadCity({ ...short, matrix: loadCityMatrixWithCutOff(short, 300) }, 'foot');

    // Eight stretches of 80 s, two of them by the stairway in 40 s: 520 s, more than the cut-off
    // of 300 s.
    const within = prepare({ durationSeconds: 5000 }, { city: near }).problem;
    const beyond = prepare({ durationSeconds: 500 }, { city: near }).problem;

    expect(within.travel.seconds[START_NODE]?.[FINISH_NODE]).toBe(520);
    expect(within.travel.seconds[FINISH_NODE]?.[START_NODE]).toBe(520);
    expect(beyond.travel.seconds[START_NODE]?.[FINISH_NODE]).toBeNull();
    expect(planningProblemSchema.safeParse(within).success).toBe(true);
    expect(planningProblemSchema.safeParse(beyond).success).toBe(true);
  });
});

describe('the walks from a start and to a finish the walking cut-off does not join (S1.1-12)', () => {
  const short = publishedTown('town-short-cut-off');
  // The inn's street node and the far tower's are 520 s apart; the cut-off is 300 s.
  const near = loadCity({ ...short, matrix: loadCityMatrixWithCutOff(short, 300) }, 'foot');
  const narrow = prepare({ durationSeconds: 5000 }, { city: near });
  const far = prepare({ durationSeconds: 5000 }, { city: near, ends: 'time-budget' });

  it('stop at the cut-off, as every walk does, unless asked to go as far as the budget', () => {
    expect(narrow.endsApart).toBe(true);
    expect(narrow.limitSeconds).toBe(5000);
    expect(fromStart(narrow, 'oak')).toBeNull();
    expect(toFinish(narrow, 'fountain')).toBeNull();

    expect(far.endsApart).toBe(true);
    expect(fromStart(far, 'oak')).toBe(7 * 80 - 120 + 20);
    expect(toFinish(far, 'fountain')).toBe(7 * 80 - 120 + 20);
    // Within the cut-off the times are those of the cut-off, and the candidates the same.
    expect(fromStart(far, 'cafe')).toBe(fromStart(narrow, 'cafe'));
    expect(toFinish(far, 'oak')).toBe(toFinish(narrow, 'oak'));
    expect(candidateIds(far)).toEqual(candidateIds(narrow));
    expect(planningProblemSchema.safeParse(far.problem).success).toBe(true);
  });

  it('are the same asked either way where the cut-off joins the ends', () => {
    const joined = prepare();

    expect(joined.endsApart).toBe(false);
    expect(prepare({}, { ends: 'time-budget' }).problem).toEqual(joined.problem);
  });

  it('are searched again as far as the budget for a request with no Route, unless the walk between the ends is what it lacked', () => {
    expect(plansEndsApartAgain(narrow, 'nothing-fits')).toBe(true);
    expect(plansEndsApartAgain(narrow, 'all-closed')).toBe(true);
    expect(plansEndsApartAgain(narrow, 'pinned-do-not-fit')).toBe(true);
    expect(plansEndsApartAgain(narrow, 'no-path')).toBe(false);
    expect(plansEndsApartAgain(narrow, 'budget-below-travel')).toBe(false);
    expect(plansEndsApartAgain(prepare(), 'nothing-fits')).toBe(false);
  });
});

/** The matrix of the town computed again with another cut-off, as bytes. */
function loadCityMatrixWithCutOff(
  published: ReturnType<typeof publishedTown>,
  cutOffSeconds: number,
): Uint8Array {
  const loaded = loadCity(published, 'foot');
  return writeMatrix(computeSparseMatrix(loaded.graph, loaded.matrix.placeNode, cutOffSeconds));
}

describe('the candidates of the problem', () => {
  it('are the Places of the version that are stops, each at its node', () => {
    const prepared = prepare();
    const places = prepared.problem.candidates.filter((candidate) => candidate.type === 'place');

    // The inn is lodging — a start or a finish, never a stop; "apart" reaches nothing.
    expect(places.map((place) => place.placeId)).toEqual([
      'fountain',
      'gallery',
      'cafe',
      'oak',
      'far-tower',
    ]);
    expect(prepared.nodeOfCandidate.get('gallery')).toBe(nodeOfPlace(town, 'gallery'));
  });

  it('carry what the version says of a Place', () => {
    const gallery = prepare().problem.candidates.find(
      (candidate) => candidate.type === 'place' && candidate.placeId === 'gallery',
    );

    expect(gallery).toEqual({
      type: 'place',
      placeId: 'gallery',
      kind: 'sight',
      experience: 'inside',
      status: 'open',
      visitSeconds: 1800,
      hours: { confidence: 'known', intervals: daily(10, 18) },
      flags: {
        alcohol: false,
        inside: true,
        stairs: false,
        paidEntry: false,
        religious: false,
        cemeteryOrMemorial: false,
      },
      themeScores: [{ themeId: 'art', value: 1000 }],
      popularity: 20,
      manual: false,
      excludedByDefault: false,
    });
  });

  it('carry the category of a Place and the mark of one no Source of popularity knows, where the version has them', () => {
    const marked = loadCity(
      publishedTown('town-marked', (listed) =>
        listed.map((one) =>
          one.placeId === 'gallery'
            ? { ...one, place: { ...one.place, categoryId: 'museum', unknownPopularity: true } }
            : one,
        ),
      ),
      'foot',
    );
    const candidates = prepare({}, { city: marked }).problem.candidates;
    const gallery = candidates.find(
      (candidate) => candidate.type === 'place' && candidate.placeId === 'gallery',
    );
    const fountain = candidates.find(
      (candidate) => candidate.type === 'place' && candidate.placeId === 'fountain',
    );

    expect(gallery).toMatchObject({ category: 'museum', unknownPopularity: true });
    // A Place with neither states neither: the problem of a version built before them is unchanged.
    expect(fountain).not.toHaveProperty('category');
    expect(fountain).not.toHaveProperty('unknownPopularity');
    expect(
      planningProblemSchema.safeParse(prepare({}, { city: marked }).problem).error,
    ).toBeUndefined();
  });

  it('take their travel times from the network of the version', () => {
    const prepared = prepare();

    // One stretch of 80 s and the 20 s from the street to the fountain.
    expect(fromStart(prepared, 'fountain')).toBe(100);
    // Two stretches, the short cut of 40 s by stairs, a stretch, and the door.
    expect(fromStart(prepared, 'cafe')).toBe(80 + 80 + 40 + 80 + 20);
  });

  it('are timed on paths without stairs when a member rules stairs out', () => {
    const prepared = prepare({
      members: [
        { memberId: 'member-1', interests: [], dealbreakers: ['no-stairs'], pace: 'normal' },
      ],
    });

    expect(prepared.avoidStairs).toBe(true);
    expect(prepared.problem.travel.avoidsStairs).toBe(true);
    expect(fromStart(prepared, 'cafe')).toBe(5 * 80 + 20);
  });

  it('leave out a Place the Party cannot walk to and on from inside the time', () => {
    // 900 s. The far tower is 540 s from the start and 20 s from the finish at the other
    // end of the street. With the finish at the start, the oak is 460 s away and as far
    // back, which does not fit, and the tower less so.
    const there = candidateIds(prepare({ durationSeconds: 900 }));
    const back = candidateIds(
      prepare({ durationSeconds: 900, finish: { kind: 'point', ...onTheStreet(0) } }),
    );

    expect(there).toContain('far-tower');
    expect(back).toContain('fountain');
    expect(back).not.toContain('oak');
    expect(back).not.toContain('far-tower');
  });

  it('are, for a request with no Route, also the Places walked to in one go whatever the time', () => {
    // Five minutes: the walk to the finish alone takes longer.
    const narrow = prepare({ durationSeconds: 300 });
    const wide = prepare({ durationSeconds: 300 }, { reach: 'walking-cut-off' });

    expect(candidateIds(narrow)).toEqual([]);
    expect(candidateIds(wide)).toEqual([
      'fountain',
      'gallery',
      'cafe',
      'oak',
      'far-tower',
      breakIdAt('cafe'),
    ]);
    expect(planningProblemSchema.safeParse(wide.problem).success).toBe(true);
    // Only the problem over the time budget says whether the cut-off adds a Place.
    expect(narrow.widerReachAddsPlaces).toBe(true);
    expect(wide.widerReachAddsPlaces).toBe(false);
  });

  it('say when the walking cut-off adds no Place, so that the problem would be the same (S1.1-12)', () => {
    const narrow = prepare({ durationSeconds: 4 * 3600 });
    const wide = prepare({ durationSeconds: 4 * 3600 }, { reach: 'walking-cut-off' });

    expect(narrow.widerReachAddsPlaces).toBe(false);
    expect(wide.problem).toEqual(narrow.problem);
  });

  it('keep a pinned Place however far it is: the planner says that it does not fit', () => {
    const prepared = prepare({
      durationSeconds: 900,
      finish: { kind: 'point', ...onTheStreet(0) },
      pinnedPlaceIds: ['far-tower'],
    });

    expect(candidateIds(prepared)).toContain('far-tower');
    expect(planningProblemSchema.safeParse(prepared.problem).success).toBe(true);
  });

  it('hold a Break option at every Place of a kind a Break is taken at, open when the Place is', () => {
    const prepared = prepare();
    const options = prepared.problem.candidates.filter((candidate) => candidate.type === 'break');

    expect(options).toEqual([
      {
        type: 'break',
        breakId: breakIdAt('cafe'),
        placeId: 'cafe',
        visitSeconds: defaultPlanningSettings.breaks.seconds,
        hours: { confidence: 'known', intervals: daily(8, 22) },
      },
    ]);
    expect(prepared.nodeOfCandidate.get(breakIdAt('cafe'))).toBe(nodeOfPlace(town, 'cafe'));
    // The Break is taken where the cafe is: no time lies between the two.
    const ids = candidateIds(prepared);
    expect(
      prepared.problem.travel.seconds[candidateNode(ids.indexOf('cafe'))]?.[
        candidateNode(ids.indexOf(breakIdAt('cafe')))
      ],
    ).toBe(0);
  });

  it('hold a Venue no Curator selected as a Break option and never as a stop, pinned or not (PLC-6)', () => {
    const breakOnly = loadCity(
      publishedTown('town-break-only', (listed) =>
        listed.map((one) =>
          one.placeId === 'cafe' ? { ...one, place: { ...one.place, breakOnly: true } } : one,
        ),
      ),
      'foot',
    );
    const ids = candidateIds(prepare({}, { city: breakOnly }));

    expect(ids).toContain(breakIdAt('cafe'));
    expect(ids).not.toContain('cafe');
    expect(candidateIds(prepare({ break: 'requested' }, { city: breakOnly }))).toContain(
      breakIdAt('cafe'),
    );
    expect(codeOf(() => prepare({ pinnedPlaceIds: ['cafe'] }, { city: breakOnly }))).toBe(
      'planning.invalid-request',
    );
    // The same cafe, selected by a Curator, is a stop and a Break option both.
    expect(candidateIds(prepare())).toEqual(expect.arrayContaining(['cafe', breakIdAt('cafe')]));
    expect(codeOf(() => prepare({ pinnedPlaceIds: ['cafe'] }))).toBe('accepted');
  });

  it('hold no Break option at a Place that is closed for now or that breaks a Dealbreaker of the Party', () => {
    const townWhere = (place: Partial<(typeof town.places)[number]>) =>
      loadCity(
        publishedTown('town-other-cafe', (listed) =>
          listed.map((one) =>
            one.placeId === 'cafe' ? { ...one, place: { ...one.place, ...place } } : one,
          ),
        ),
        'foot',
      );
    const sober = routeRequest({
      members: [
        { memberId: 'member-1', interests: [], dealbreakers: ['no-alcohol'], pace: 'normal' },
      ],
    }).members;
    const outdoors = routeRequest({
      members: [
        { memberId: 'member-1', interests: [], dealbreakers: ['no-inside'], pace: 'normal' },
      ],
    }).members;
    const cafe = town.places.find((place) => place.placeId === 'cafe');
    if (cafe === undefined) throw new Error('The town has a cafe.');
    const bar = townWhere({ flags: { ...cafe.flags, alcohol: true } });

    expect(
      candidateIds(prepare({}, { city: townWhere({ status: 'temporarily-closed' }) })),
    ).not.toContain(breakIdAt('cafe'));
    expect(candidateIds(prepare({ members: sober }, { city: bar }))).not.toContain(
      breakIdAt('cafe'),
    );
    expect(candidateIds(prepare({}, { city: bar }))).toContain(breakIdAt('cafe'));
    // A Break is no visit inside: "not inside" does not rule it out.
    expect(candidateIds(prepare({ members: outdoors }))).toContain(breakIdAt('cafe'));
  });

  it('hold no Break option where the settings name no kind for one', () => {
    const none = { ...defaultPlanningSettings, breaks: { kindIds: [], seconds: 1800 } };

    expect(candidateIds(prepare({}, { settings: none }))).not.toContain(breakIdAt('cafe'));
  });
});

describe('opening hours for the requested time (ADR-0029, point 6)', () => {
  const galleryHours = (prepared: PreparedRequest) => {
    const gallery = prepared.problem.candidates.find(
      (candidate) => candidate.type === 'place' && candidate.placeId === 'gallery',
    );
    return gallery?.hours;
  };

  it('are the intervals of the version for an Outing inside its horizon', () => {
    const prepared = prepare();

    expect(prepared.hoursShiftSeconds).toBe(0);
    expect(galleryHours(prepared)).toEqual({ confidence: 'known', intervals: daily(10, 18) });
  });

  it('are the last week of the horizon moved forward by whole weeks for a later date', () => {
    // The horizon ends after its fourteenth day; this Tuesday is five weeks after the second.
    const startAt = TUESDAY_MORNING + 5 * 7 * 86_400;
    const prepared = prepare({ when: { kind: 'at', startAt } });

    expect(prepared.hoursShiftSeconds).toBe(4 * 7 * 86_400);
    const hours = galleryHours(prepared);
    if (hours?.confidence !== 'known') throw new Error('The gallery states its hours.');
    // Open from ten to six on the day of the Outing, as on the Tuesday of the last week.
    expect(hours.intervals).toContainEqual({ opensAt: startAt, closesAt: startAt + 8 * 3600 });
    expect(planningProblemSchema.safeParse(prepared.problem).success).toBe(true);
  });

  it('stay unknown where the version knows no interval', () => {
    const oak = prepare().problem.candidates.find(
      (candidate) => candidate.type === 'place' && candidate.placeId === 'oak',
    );

    expect(oak?.hours).toEqual({ confidence: 'unknown' });
  });
});

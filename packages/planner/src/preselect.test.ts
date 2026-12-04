import {
  candidateNode,
  dealbreakerFlags,
  dealbreakers,
  type Hours,
  type PlaceCandidate,
  placeStatuses,
  planningProblemSchema,
  type PlanningProblem,
  SCORE_SCALE,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig, type PlannerConfig, plannerConfigById } from './config.ts';
import { preselectCandidates, type Preselection } from './preselect.ts';
import {
  breakOf,
  DOMINANT_KIND,
  FIRST_CONFIG_ID,
  KIND_LEFT_OUT,
  LARGE_PROBLEM_PINS,
  largeProblem,
  memberOf,
  placeOf,
  problemOf,
  reordered,
  shuffledOrder,
  START_AT,
} from './testing/problems.ts';
import { singleStopRoutes } from './testing/single-stop.ts';

const config = currentPlannerConfig;
/** The first version of the configuration, which ranks by score alone. */
const first = plannerConfigById(FIRST_CONFIG_ID) ?? config;

/** A configuration small enough for its limit and its ceiling to bind on a dozen candidates. */
const tight: PlannerConfig = {
  ...config,
  id: 'planner-test-tight',
  preselection: { limit: 6, kindCeiling: 2 },
};

/** The measured number of routable Places in the area of one three-hour Outing (ADR-0006, point 12). */
const MEASURED_PLACES = 709;

const idsOf = (preselection: Preselection) =>
  preselection.places.map((entry) => entry.place.placeId);

function countByKind(preselection: Preselection): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { place } of preselection.places) {
    counts.set(place.kind, (counts.get(place.kind) ?? 0) + 1);
  }
  return counts;
}

/** A preselection without the positions of its candidates, which a reordering moves by definition. */
function withoutPositions(preselection: Preselection) {
  return {
    ...preselection,
    places: preselection.places.map(({ candidateIndex: _, ...entry }) => entry),
    breaks: preselection.breaks.map(({ candidateIndex: _, ...entry }) => entry),
  };
}

/**
 * Whether the problem forbids the Place, written here a second time and on
 * purpose not shared with the planner.
 */
function isForbidden(problem: PlanningProblem, place: PlaceCandidate): boolean {
  const pinned = problem.pinnedPlaceIds.includes(place.placeId);
  const asked = problem.requestedKindIds.includes(place.kind);
  const inside = place.experience === 'inside';

  return (
    place.status === 'permanently-closed' ||
    (inside && place.status === 'temporarily-closed') ||
    (inside && !problem.allowInside) ||
    (inside && problem.excludeUnknownHours && place.hours.confidence === 'unknown') ||
    (place.excludedByDefault && !asked && !pinned) ||
    problem.party.members.some((member) =>
      member.dealbreakers.some((dealbreaker) => place.flags[dealbreakerFlags[dealbreaker]]),
    )
  );
}

const THEMES = ['theme-a', 'theme-b', 'theme-c', 'theme-d'] as const;

/** True once in six. */
const seldom = fc.integer({ min: 0, max: 5 }).map((drawn) => drawn === 0);

/**
 * Problems of the planner's own suite, beside those every suite shares: more
 * candidates than the list may hold, one kind in the majority, scores and
 * views drawn from few values so that ties are the rule, and a matrix with
 * pairs left out. The shared generator seldom gives more than a handful of
 * Places that may be on a Route, which the limit and the ceiling never meet.
 */
const crowdedProblems: fc.Arbitrary<PlanningProblem> = fc
  .record({
    placeCount: fc.integer({ min: 8, max: 40 }),
    breakCount: fc.integer({ min: 0, max: 2 }),
  })
  .chain(({ placeCount, breakCount }) => {
    const size = placeCount + breakCount + 2;
    const exactly = <T>(arbitrary: fc.Arbitrary<T>, length: number) =>
      fc.array(arbitrary, { minLength: length, maxLength: length });

    const hours: fc.Arbitrary<Hours> = fc.oneof(
      { weight: 3, arbitrary: fc.constant<Hours>({ confidence: 'unknown' }) },
      {
        weight: 1,
        arbitrary: fc
          .record({
            offset: fc.integer({ min: -3600, max: 7200 }),
            length: fc.integer({ min: 600, max: 21_600 }),
          })
          .map(({ offset, length }): Hours => ({
            confidence: 'known',
            intervals: [{ opensAt: START_AT + offset, closesAt: START_AT + offset + length }],
          })),
      },
    );

    const place = fc.record({
      kind: fc.constantFrom(
        DOMINANT_KIND,
        DOMINANT_KIND,
        DOMINANT_KIND,
        'kind-b',
        'kind-c',
        KIND_LEFT_OUT,
      ),
      inside: seldom,
      status: fc.oneof(
        { weight: 6, arbitrary: fc.constant('open' as const) },
        { weight: 1, arbitrary: fc.constantFrom(...placeStatuses) },
      ),
      visitSeconds: fc.integer({ min: 0, max: 1800 }),
      hours,
      flags: fc.record({
        alcohol: seldom,
        stairs: seldom,
        paidEntry: seldom,
        religious: seldom,
        cemeteryOrMemorial: seldom,
      }),
      themeScores: fc
        .subarray([...THEMES])
        .chain((themes) =>
          exactly(fc.constantFrom(0, 500, 1000), themes.length).map((values) =>
            themes.map((themeId, index) => ({ themeId, value: values[index] ?? 0 })),
          ),
        ),
      popularity: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 40 })),
    });

    const member = fc.record({
      themeWeights: fc
        .subarray([...THEMES])
        .chain((themes) =>
          exactly(fc.constantFrom(-500, 0, 1000), themes.length).map((values) =>
            themes.map((themeId, index) => ({ themeId, value: values[index] ?? 0 })),
          ),
        ),
      dealbreakers: fc.oneof(
        { weight: 2, arbitrary: fc.constant([]) },
        {
          weight: 1,
          arbitrary: fc.uniqueArray(fc.constantFrom(...dealbreakers), { maxLength: 2 }),
        },
      ),
      pacePercent: fc.constantFrom(80, 100, 125),
    });

    const node = fc.record({
      x: fc.integer({ min: 0, max: 8 }),
      y: fc.integer({ min: 0, max: 8 }),
      reachable: fc.integer({ min: 0, max: 19 }).map((drawn) => drawn !== 0),
    });

    return fc
      .record({
        places: exactly(place, placeCount),
        members: fc.array(member, { minLength: 1, maxLength: 3 }),
        nodes: exactly(node, size),
        // Which pairs the matrix leaves out, as a sparse one does.
        leftOutPairs: fc.integer({ min: 5, max: 40 }),
        secondsPerBlock: fc.integer({ min: 60, max: 180 }),
        timeBudgetSeconds: fc.integer({ min: 3600, max: 21_600 }),
        bufferSeconds: fc.integer({ min: 0, max: 900 }),
        refuseInside: seldom,
        unusualPercent: fc.constantFrom(0, 25, 50, 75, 100),
        excludeUnknownHours: seldom,
        pinned: fc.subarray(
          Array.from({ length: placeCount }, (_, index) => index),
          { maxLength: 3 },
        ),
        requestedKindIds: fc.subarray([DOMINANT_KIND, KIND_LEFT_OUT]),
      })
      .map((drawn): PlanningProblem => {
        const places = drawn.places.map(({ inside, flags, kind, ...rest }, index) =>
          placeOf(`place-${index}`, {
            ...rest,
            kind,
            excludedByDefault: kind === KIND_LEFT_OUT,
            experience: inside ? 'inside' : 'outside',
            flags,
          }),
        );
        const breaks = Array.from({ length: breakCount }, (_, index) => breakOf(`break-${index}`));

        return problemOf([...places, ...breaks], {
          party: {
            members: drawn.members.map((profile, index) =>
              memberOf({ ...profile, memberId: `member-${index}` }),
            ),
          },
          timeBudgetSeconds: drawn.timeBudgetSeconds,
          bufferSeconds: drawn.bufferSeconds,
          allowInside: !drawn.refuseInside,
          unusualPercent: drawn.unusualPercent,
          excludeUnknownHours: drawn.excludeUnknownHours,
          pinnedPlaceIds: drawn.pinned.map((index) => `place-${index}`),
          requestedKindIds: drawn.requestedKindIds,
          travel: {
            avoidsStairs: true,
            seconds: drawn.nodes.map((from, fromIndex) =>
              drawn.nodes.map((to, toIndex) => {
                if (fromIndex === toIndex) return 0;
                if (!from.reachable || !to.reachable) return null;
                if ((fromIndex * 7 + toIndex * 13) % drawn.leftOutPairs === 0) return null;
                return (Math.abs(from.x - to.x) + Math.abs(from.y - to.y)) * drawn.secondsPerBlock;
              }),
            ),
          },
        });
      });
  });

/** A generated problem, a way to reorder its candidates, and one of the two configurations. */
const reorderedProblems = fc
  .oneof(planningProblemArbitrary({ maxCandidates: 30 }), crowdedProblems)
  .chain((problem) =>
    fc.record({
      problem: fc.constant(problem),
      order: fc.shuffledSubarray(
        problem.candidates.map((_, index) => index),
        { minLength: problem.candidates.length },
      ),
      members: fc.shuffledSubarray([...problem.party.members], {
        minLength: problem.party.members.length,
      }),
      usedConfig: fc.constantFrom(config, tight),
    }),
  );

describe('preselection on a problem of the measured size', () => {
  const problem = largeProblem(20261201, MEASURED_PLACES);
  const preselection = preselectCandidates(problem, config);

  it('is a problem the schema accepts, of 709 Places', () => {
    expect(planningProblemSchema.safeParse(problem).success).toBe(true);
    expect(problem.candidates.filter((candidate) => candidate.type === 'place')).toHaveLength(
      MEASURED_PLACES,
    );
  });

  it('returns at most the limit, and here exactly the limit', () => {
    expect(config.preselection.limit).toBe(150);
    expect(preselection.places).toHaveLength(150);
    expect(preselection.left.limit).toBeGreaterThan(0);
  });

  it('keeps every pinned Place, which nothing but the pin would have kept', () => {
    const kept = new Set(idsOf(preselection));

    expect(problem.pinnedPlaceIds).toHaveLength(LARGE_PROBLEM_PINS);
    for (const placeId of problem.pinnedPlaceIds) expect(kept.has(placeId)).toBe(true);
    expect(preselection.blockedPins).toEqual([]);

    const unpinned = preselectCandidates({ ...problem, pinnedPlaceIds: [] }, config);
    const keptUnpinned = new Set(idsOf(unpinned));
    for (const placeId of problem.pinnedPlaceIds) expect(keptUnpinned.has(placeId)).toBe(false);
  });

  it('holds no kind above its ceiling, and the dominant kind exactly at it', () => {
    const counts = countByKind(preselection);

    for (const count of counts.values()) {
      expect(count).toBeLessThanOrEqual(config.preselection.kindCeiling);
    }
    expect(counts.get(DOMINANT_KIND)).toBe(config.preselection.kindCeiling);
    expect(preselection.left.kindCeiling).toBeGreaterThan(0);
  });

  it('holds no Place of the kind left out by default, and none the problem forbids', () => {
    for (const { place } of preselection.places) {
      expect(place.kind).not.toBe(KIND_LEFT_OUT);
      expect(isForbidden(problem, place)).toBe(false);
    }
    expect(preselection.left.excluded).toBeGreaterThan(0);
  });

  it('accounts for every Place of the problem', () => {
    const { excluded, noPath, overBudget, closed, kindCeiling, limit, barred } = preselection.left;

    expect(
      preselection.places.length + excluded + noPath + overBudget + closed + kindCeiling + limit,
    ).toBe(MEASURED_PLACES);
    expect(barred).toBe(0);
    expect(noPath).toBeGreaterThan(0);
  });

  it('keeps the Break options apart from the Places, outside the limit', () => {
    expect(preselection.breaks.map((entry) => entry.option.breakId)).toEqual([
      'break-0',
      'break-1',
    ]);
  });

  it('does not change when the candidates are shuffled', () => {
    for (let seed = 1; seed <= 5; seed += 1) {
      const shuffled = reordered(problem, shuffledOrder(problem.candidates.length, seed));

      expect(withoutPositions(preselectCandidates(shuffled, config))).toEqual(
        withoutPositions(preselection),
      );
    }
  });

  it('is named after the configuration it was made with', () => {
    expect(preselection.configId).toBe(config.id);
  });
});

describe('preselection, whatever the problem', () => {
  it('is tried on problems the schema accepts', () => {
    fc.assert(
      fc.property(crowdedProblems, (problem) => {
        expect(planningProblemSchema.safeParse(problem).success).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('never changes when the candidate list is shuffled', () => {
    fc.assert(
      fc.property(reorderedProblems, ({ problem, order, usedConfig }) => {
        const shuffled = reordered(problem, order);

        expect(withoutPositions(preselectCandidates(shuffled, usedConfig))).toEqual(
          withoutPositions(preselectCandidates(problem, usedConfig)),
        );
      }),
      { numRuns: 1000 },
    );
  });

  it('never changes in what it keeps when the members, the pins and the kinds asked for are listed in another order', () => {
    fc.assert(
      fc.property(reorderedProblems, ({ problem, members, usedConfig }) => {
        const relisted: PlanningProblem = {
          ...problem,
          party: { members },
          pinnedPlaceIds: [...problem.pinnedPlaceIds].reverse(),
          requestedKindIds: [...problem.requestedKindIds].reverse(),
        };
        const first = preselectCandidates(problem, usedConfig);
        const second = preselectCandidates(relisted, usedConfig);

        expect(idsOf(second)).toEqual(idsOf(first));
        expect(second.places.map((entry) => entry.score.total)).toEqual(
          first.places.map((entry) => entry.score.total),
        );
        expect(second.blockedPins).toEqual(first.blockedPins);
        expect(second.left).toEqual(first.left);
      }),
      { numRuns: 300 },
    );
  });

  it('never keeps an excluded Place', () => {
    fc.assert(
      fc.property(reorderedProblems, ({ problem, usedConfig }) => {
        const preselection = preselectCandidates(problem, usedConfig);

        for (const { place } of preselection.places) {
          expect(isForbidden(problem, place)).toBe(false);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('keeps every pinned Place, or says what forbids it, and never both', () => {
    fc.assert(
      fc.property(reorderedProblems, ({ problem, usedConfig }) => {
        const preselection = preselectCandidates(problem, usedConfig);
        const kept = new Set(idsOf(preselection));
        const blocked = new Map(
          preselection.blockedPins.map((pin) => [pin.placeId, pin.exclusions]),
        );

        for (const placeId of problem.pinnedPlaceIds) {
          expect(kept.has(placeId)).toBe(!blocked.has(placeId));
          if (blocked.has(placeId)) expect(blocked.get(placeId)).not.toEqual([]);
        }
        expect(blocked.size + preselection.places.filter((entry) => entry.pinned).length).toBe(
          problem.pinnedPlaceIds.length,
        );
      }),
      { numRuns: 1000 },
    );
  });

  it('stays within the limit and the ceiling, but for the pinned Places', () => {
    fc.assert(
      fc.property(reorderedProblems, ({ problem, usedConfig }) => {
        const preselection = preselectCandidates(problem, usedConfig);
        const { limit, kindCeiling } = usedConfig.preselection;
        const pinned = preselection.places.filter((entry) => entry.pinned);

        expect(preselection.places.length).toBeLessThanOrEqual(Math.max(limit, pinned.length));
        for (const [kind, count] of countByKind(preselection)) {
          const pinnedOfKind = pinned.filter((entry) => entry.place.kind === kind).length;
          expect(count).toBeLessThanOrEqual(Math.max(kindCeiling, pinnedOfKind));
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('lists each kept candidate once, at its position in the problem, in the fixed order', () => {
    fc.assert(
      fc.property(reorderedProblems, ({ problem, usedConfig }) => {
        const preselection = preselectCandidates(problem, usedConfig);

        expect(new Set(idsOf(preselection)).size).toBe(preselection.places.length);
        for (const entry of preselection.places) {
          expect(problem.candidates[entry.candidateIndex]).toBe(entry.place);
          expect(candidateNode(entry.candidateIndex)).toBeLessThan(problem.travel.seconds.length);
        }
        for (const entry of preselection.breaks) {
          expect(problem.candidates[entry.candidateIndex]).toBe(entry.option);
        }

        const places = preselection.places;
        for (let index = 1; index < places.length; index += 1) {
          const before = places[index - 1];
          const after = places[index];
          if (before === undefined || after === undefined) continue;

          const keys = (entry: typeof before) =>
            [-entry.score.worth, -entry.score.total, -entry.score.popularityLevel] as const;
          const [worthBefore, scoreBefore, levelBefore] = keys(before);
          const [worthAfter, scoreAfter, levelAfter] = keys(after);
          const inOrder =
            worthBefore < worthAfter ||
            (worthBefore === worthAfter &&
              (scoreBefore < scoreAfter ||
                (scoreBefore === scoreAfter &&
                  (levelBefore < levelAfter ||
                    (levelBefore === levelAfter && before.place.placeId < after.place.placeId)))));

          expect(inOrder).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('never leaves out, but for the limit and the ceiling, a Place that a Route can hold', () => {
    const roomy: PlannerConfig = {
      ...config,
      id: 'planner-test-roomy',
      preselection: { limit: 10_000, kindCeiling: 10_000 },
    };

    fc.assert(
      fc.property(reorderedProblems, ({ problem }) => {
        // The verifier knows no kind left out by default, so every kind is asked for;
        // and a Place is judged alone, so nothing is pinned and no Break is due.
        const asking: PlanningProblem = {
          ...problem,
          pinnedPlaceIds: [],
          break: { required: false },
          requestedKindIds: [
            ...new Set(
              problem.candidates.flatMap((candidate) =>
                candidate.type === 'place' ? [candidate.kind] : [],
              ),
            ),
          ],
        };
        const places = new Set(idsOf(preselectCandidates(asking, roomy)));

        // The Routes of one stop are written by hand and judged by the
        // verifier: neither knows a rule of the preselection.
        for (const candidate of asking.candidates) {
          if (candidate.type !== 'place') continue;
          const heldByARoute = singleStopRoutes(asking, candidate.placeId).some(
            (route) => verifyRoute(asking, route).length === 0,
          );

          if (heldByARoute) expect(places.has(candidate.placeId)).toBe(true);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('meets, in the generated problems, what the properties above are about', () => {
    const samples = fc.sample(reorderedProblems, { seed: 3, numRuns: 400 });
    const results = samples.map(({ problem, usedConfig }) => ({
      problem,
      preselection: preselectCandidates(problem, usedConfig),
    }));
    const total = (pick: (preselection: Preselection) => number) =>
      results.reduce((sum, { preselection }) => sum + pick(preselection), 0);

    expect(total((preselection) => preselection.places.length)).toBeGreaterThan(1000);
    expect(total((preselection) => preselection.left.excluded)).toBeGreaterThan(500);
    expect(total((preselection) => preselection.left.kindCeiling)).toBeGreaterThan(100);
    expect(total((preselection) => preselection.left.limit)).toBeGreaterThan(20);
    expect(total((preselection) => preselection.blockedPins.length)).toBeGreaterThan(5);
    expect(
      total((preselection) => preselection.places.filter((entry) => entry.pinned).length),
    ).toBeGreaterThan(20);
  });
});

describe('the fixed rule of preselection', () => {
  const likes = { members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: 1000 }] })] };
  const scored = (placeId: string, value: number, overrides: Parameters<typeof placeOf>[1] = {}) =>
    placeOf(placeId, { themeScores: [{ themeId: 'theme-a', value }], ...overrides });

  it('orders by score, then by popularity level, then by Place identifier (planner-1)', () => {
    const candidates = [
      // Viewed, but not among the most viewed quarter: equal to the unviewed.
      scored('place-c', 500, { popularity: 3 }),
      scored('place-b', 500),
      scored('place-9', 500),
      scored('place-10', 500),
      scored('place-popular', 500, { popularity: 70 }),
      scored('place-best', 900, { popularity: 80 }),
      scored('place-a', 100),
      scored('place-z', 100),
    ];
    // In the middle the setting adds nothing to the score: popularity only breaks the tie.
    const problem = problemOf(candidates, { party: likes, unusualPercent: 50 });

    expect(idsOf(preselectCandidates(problem, first))).toEqual([
      'place-best',
      'place-popular',
      'place-10',
      'place-9',
      'place-b',
      'place-c',
      'place-a',
      'place-z',
    ]);
  });

  it('orders by worth for the request first: a longer visit, and one inside where the request allows it (planner-2)', () => {
    const candidates = [
      scored('place-short', 500, { visitSeconds: 300 }),
      scored('place-long', 500, { visitSeconds: 2400 }),
      scored('place-inside', 500, { visitSeconds: 600, experience: 'inside' }),
      scored('place-plain', 500, { visitSeconds: 600 }),
      scored('place-liked', 900, { visitSeconds: 600 }),
    ];
    const orderOf = (allowInside: boolean) =>
      idsOf(preselectCandidates(problemOf(candidates, { party: likes, allowInside }), config));

    // Forty minutes are worth twice ten; ten inside two and a half times as much.
    expect(orderOf(true)).toEqual([
      'place-inside',
      'place-long',
      'place-liked',
      'place-plain',
      'place-short',
    ]);
    // Not allowed inside, the Place is not a candidate at all.
    expect(orderOf(false)).toEqual(['place-long', 'place-liked', 'place-plain', 'place-short']);
  });

  it('lets the setting move the most viewed Places up for familiar and down for unusual', () => {
    const candidates = [
      scored('place-famous', 500, { popularity: 900 }),
      scored('place-quiet-1', 600),
      scored('place-quiet-2', 400),
      scored('place-quiet-3', 300),
    ];
    const orderAt = (unusualPercent: number) =>
      idsOf(preselectCandidates(problemOf(candidates, { party: likes, unusualPercent }), config));

    expect(orderAt(0)[0]).toBe('place-famous');
    expect(orderAt(50)).toEqual([
      'place-quiet-1',
      'place-famous',
      'place-quiet-2',
      'place-quiet-3',
    ]);
    expect(orderAt(100)).toEqual([
      'place-quiet-1',
      'place-quiet-2',
      'place-quiet-3',
      'place-famous',
    ]);
  });

  it('gives each kept Place its score', () => {
    const problem = problemOf([scored('place-1', 700)], { party: likes });

    expect(preselectCandidates(problem, config).places).toEqual([
      {
        place: problem.candidates[0],
        candidateIndex: 0,
        pinned: false,
        score: {
          total: (700 * config.scoreScale) / SCORE_SCALE,
          byMember: [(700 * config.scoreScale) / SCORE_SCALE],
          popularity: 0,
          popularityLevel: 0,
          // A visit of the reference length: the Place by itself for the member, and the score.
          worth: ((10 * config.worth.ownPercent + 700) * config.scoreScale) / SCORE_SCALE,
        },
      },
    ]);
  });

  it('applies the ceiling per kind to the best of the kind and passes on to other kinds', () => {
    const candidates = [
      scored('place-a1', 900),
      scored('place-a2', 800),
      scored('place-a3', 700),
      scored('place-b1', 100, { kind: 'kind-b' }),
      scored('place-b2', 90, { kind: 'kind-b' }),
      scored('place-b3', 80, { kind: 'kind-b' }),
      scored('place-c1', 10, { kind: 'kind-c' }),
    ];
    const preselection = preselectCandidates(problemOf(candidates, { party: likes }), tight);

    expect(idsOf(preselection)).toEqual([
      'place-a1',
      'place-a2',
      'place-b1',
      'place-b2',
      'place-c1',
    ]);
    expect(preselection.left).toMatchObject({ kindCeiling: 2, limit: 0 });
  });

  it('cuts at the limit', () => {
    const candidates = Array.from({ length: 9 }, (_, index) =>
      scored(`place-${index}`, 900 - index * 100, { kind: `kind-${index}` }),
    );
    const preselection = preselectCandidates(problemOf(candidates, { party: likes }), tight);

    expect(idsOf(preselection)).toEqual([
      'place-0',
      'place-1',
      'place-2',
      'place-3',
      'place-4',
      'place-5',
    ]);
    expect(preselection.left).toMatchObject({ kindCeiling: 0, limit: 3 });
  });

  it('leaves out the Places an option may not repeat, and fills the list from those that remain', () => {
    const candidates = Array.from({ length: 9 }, (_, index) =>
      scored(`place-${index}`, 900 - index * 100, { kind: `kind-${index}` }),
    );
    const problem = problemOf(candidates, { party: likes });
    const preselection = preselectCandidates(problem, tight, new Set(['place-0', 'place-3']));

    expect(idsOf(preselection)).toEqual([
      'place-1',
      'place-2',
      'place-4',
      'place-5',
      'place-6',
      'place-7',
    ]);
    expect(preselection.left).toMatchObject({ barred: 2, limit: 1 });
    // The score of a Place is that of the whole problem, whatever is barred.
    expect(preselection.places.map((entry) => entry.score)).toEqual(
      preselectCandidates(problem, { ...tight, preselection: { limit: 9, kindCeiling: 9 } })
        .places.filter((entry) => !['place-0', 'place-3', 'place-8'].includes(entry.place.placeId))
        .map((entry) => entry.score),
    );
  });

  it('never bars a pinned Place, and never lets a way lead through a barred one', () => {
    // start, finish, a, b: the only way to b and on leads through a.
    const candidates = [scored('place-a', 100), scored('place-b', 900, { kind: 'kind-b' })];
    const seconds = [
      [0, 60, 60, null],
      [60, 0, 60, null],
      [60, 60, 0, 60],
      [null, null, 60, 0],
    ];
    const problem = problemOf(candidates, {
      party: likes,
      travel: { avoidsStairs: false, seconds },
    });

    expect(idsOf(preselectCandidates(problem, config))).toEqual(['place-b', 'place-a']);
    const without = preselectCandidates(problem, config, new Set(['place-a']));
    expect(idsOf(without)).toEqual([]);
    expect(without.left).toMatchObject({ barred: 1, noPath: 1 });

    const pinning = { ...problem, pinnedPlaceIds: ['place-a'] };
    expect(idsOf(preselectCandidates(pinning, config, new Set(['place-a'])))).toEqual([
      'place-b',
      'place-a',
    ]);
  });

  it('counts a pinned Place toward the ceiling of its kind and toward the limit', () => {
    const candidates = [
      scored('place-a1', 900),
      scored('place-a2', 800),
      scored('place-a3', 0),
      scored('place-b1', 100, { kind: 'kind-b' }),
    ];
    const problem = problemOf(candidates, { party: likes, pinnedPlaceIds: ['place-a3'] });
    const preselection = preselectCandidates(problem, tight);

    expect(idsOf(preselection)).toEqual(['place-a1', 'place-b1', 'place-a3']);
    expect(preselection.places.map((entry) => entry.pinned)).toEqual([false, false, true]);
  });

  it('keeps the pinned Places even when they alone pass the ceiling and the limit', () => {
    const candidates = Array.from({ length: 8 }, (_, index) => scored(`place-${index}`, 100));
    const problem = problemOf(candidates, {
      party: likes,
      pinnedPlaceIds: candidates.slice(0, 7).map((place) => place.placeId),
    });
    const preselection = preselectCandidates(problem, tight);

    expect(idsOf(preselection)).toEqual(problem.pinnedPlaceIds);
    expect(preselection.left).toMatchObject({ kindCeiling: 1, limit: 0 });
  });

  it('keeps a pinned Place that does not fit, so that the search can say what to relax', () => {
    const candidates = [
      scored('place-near', 900),
      scored('place-long', 900, { visitSeconds: 86_400 }),
    ];
    const problem = problemOf(candidates, { party: likes });

    expect(idsOf(preselectCandidates(problem, config))).toEqual(['place-near']);
    expect(preselectCandidates(problem, config).left.overBudget).toBe(1);
    expect(
      idsOf(preselectCandidates({ ...problem, pinnedPlaceIds: ['place-long'] }, config)),
    ).toEqual(['place-long', 'place-near']);
  });

  it('reports a pinned Place the problem forbids instead of keeping it', () => {
    const candidates = [
      placeOf('place-bar', { flags: { alcohol: true } }),
      placeOf('place-gone', { status: 'permanently-closed' }),
      placeOf('place-fine'),
    ];
    const problem = problemOf(candidates, {
      party: { members: [memberOf({ dealbreakers: ['no-alcohol'] })] },
      pinnedPlaceIds: ['place-gone', 'place-fine', 'place-bar'],
    });
    const preselection = preselectCandidates(problem, config);

    expect(idsOf(preselection)).toEqual(['place-fine']);
    expect(preselection.blockedPins).toEqual([
      { placeId: 'place-bar', exclusions: [{ reason: 'dealbreaker', dealbreaker: 'no-alcohol' }] },
      { placeId: 'place-gone', exclusions: [{ reason: 'permanently-closed' }] },
    ]);
    expect(preselection.left.excluded).toBe(2);
  });

  it('leaves out what cannot be reached, is out of the budget or is closed, each counted', () => {
    const open = { opensAt: 0, closesAt: 1 };
    const candidates = [
      placeOf('place-fine'),
      placeOf('place-closed', { hours: { confidence: 'known', intervals: [open] } }),
      placeOf('place-long', { visitSeconds: 86_400 }),
      placeOf('place-island'),
    ];
    const seconds = [
      [0, 60, 60, 60, 60, null],
      [60, 0, 60, 60, 60, null],
      [60, 60, 0, 60, 60, null],
      [60, 60, 60, 0, 60, null],
      [60, 60, 60, 60, 0, null],
      [null, null, null, null, null, 0],
    ];
    const preselection = preselectCandidates(
      problemOf(candidates, { travel: { avoidsStairs: false, seconds } }),
      config,
    );

    expect(idsOf(preselection)).toEqual(['place-fine']);
    expect(preselection.left).toEqual({
      excluded: 0,
      noPath: 1,
      overBudget: 1,
      closed: 1,
      kindCeiling: 0,
      limit: 0,
      barred: 0,
    });
  });

  it('keeps the Break options that fit, by identifier', () => {
    const candidates = [
      breakOf('break-9'),
      placeOf('place-1'),
      breakOf('break-10'),
      breakOf('break-long', { visitSeconds: 86_400 }),
    ];
    const preselection = preselectCandidates(problemOf(candidates), config);

    expect(preselection.breaks).toEqual([
      { option: candidates[2], candidateIndex: 2 },
      { option: candidates[0], candidateIndex: 0 },
    ]);
  });

  it('answers a problem without candidates', () => {
    expect(preselectCandidates(problemOf([]), config)).toEqual({
      configId: config.id,
      places: [],
      breaks: [],
      blockedPins: [],
      left: {
        excluded: 0,
        noPath: 0,
        overBudget: 0,
        closed: 0,
        kindCeiling: 0,
        limit: 0,
        barred: 0,
      },
    });
  });

  it('uses the current configuration unless another is given', () => {
    const problem = problemOf([placeOf('place-1')]);

    expect(preselectCandidates(problem)).toEqual(preselectCandidates(problem, config));
  });
});

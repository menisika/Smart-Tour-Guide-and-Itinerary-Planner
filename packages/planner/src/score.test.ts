import { planningProblemSchema, SCORE_SCALE } from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig, type PlannerConfig, plannerConfigById } from './config.ts';
import {
  placeScorer,
  popularityLevels,
  themeContributions,
  visitWeight,
  worthOf,
} from './score.ts';
import {
  FIRST_CONFIG_ID,
  memberOf,
  placeOf,
  problemOf,
  reordered,
  shuffledOrder,
} from './testing/problems.ts';

const config = currentPlannerConfig;
/** The first version of the configuration: popularity of the most viewed quarter, worth as the score. */
const first = plannerConfigById(FIRST_CONFIG_ID) ?? config;
/** One fully liked theme that a Place fits fully. */
const ONE = config.scoreScale;

const liked = { themeId: 'theme-a', value: SCORE_SCALE };
const disliked = { themeId: 'theme-b', value: -SCORE_SCALE / 2 };

describe('the score of a Place for a member', () => {
  const place = placeOf('place-1', {
    themeScores: [
      { themeId: 'theme-a', value: 800 },
      { themeId: 'theme-b', value: 400 },
      { themeId: 'theme-c', value: 1000 },
    ],
  });

  it('is positive for a liked theme, zero for a neutral one, negative for a disliked one', () => {
    const scoreWith = (themeWeights: (typeof liked)[]) =>
      placeScorer(
        problemOf([place], { party: { members: [memberOf({ themeWeights })] } }),
        config,
      )(place).total;

    expect(scoreWith([liked])).toBe((ONE * 800) / 1000);
    expect(scoreWith([])).toBe(0);
    expect(scoreWith([{ themeId: 'theme-c', value: 0 }])).toBe(0);
    expect(scoreWith([disliked])).toBe((-ONE * 200) / 1000);
  });

  it('is the sum over the themes of the weight times the score', () => {
    const problem = problemOf([place], {
      party: { members: [memberOf({ themeWeights: [liked, disliked] })] },
    });

    expect(placeScorer(problem, config)(place)).toEqual({
      total: (ONE * 600) / 1000,
      byMember: [(ONE * 600) / 1000],
      popularity: 0,
      popularityLevel: 0,
      worth: (ONE * config.worth.ownPercent) / 100 + (ONE * 600) / 1000,
    });
  });

  it('follows a weight a Wish has changed for this request', () => {
    const profile = problemOf([place], {
      party: { members: [memberOf({ themeWeights: [liked] })] },
    });
    // The Wish asks for more of the third theme and wins over the Profile on the first.
    const withWish = problemOf([place], {
      party: {
        members: [
          memberOf({
            themeWeights: [
              { themeId: 'theme-a', value: 0 },
              { themeId: 'theme-c', value: SCORE_SCALE },
            ],
          }),
        ],
      },
    });

    expect(placeScorer(profile, config)(place).total).toBe((ONE * 800) / 1000);
    expect(placeScorer(withWish, config)(place).total).toBe(ONE);
  });

  it('is kept per member, in the order of the Party, and summed for the request', () => {
    const problem = problemOf([place], {
      party: {
        members: [
          memberOf({ memberId: 'member-1', themeWeights: [liked] }),
          memberOf({ memberId: 'member-2', themeWeights: [disliked] }),
        ],
      },
    });

    expect(placeScorer(problem, config)(place)).toMatchObject({
      byMember: [(ONE * 800) / 1000, (-ONE * 200) / 1000],
      total: (ONE * 600) / 1000,
    });
  });

  it('is exact at the scale of the configuration and rounded toward zero at a coarser one', () => {
    const odd = placeOf('place-odd', { themeScores: [{ themeId: 'theme-a', value: 333 }] });
    const weights = [{ themeId: 'theme-a', value: 333 }];
    const problem = problemOf([odd], { party: { members: [memberOf({ themeWeights: weights })] } });
    const negative = problemOf([odd], {
      party: { members: [memberOf({ themeWeights: [{ themeId: 'theme-a', value: -333 }] })] },
    });
    const coarse: PlannerConfig = { ...config, scoreScale: SCORE_SCALE };

    expect(placeScorer(problem, config)(odd).total).toBe(110_889);
    expect(placeScorer(problem, coarse)(odd).total).toBe(110);
    expect(placeScorer(negative, coarse)(odd).total).toBe(-110);
  });

  it('never gives a negative zero, which one engine could write differently', () => {
    const none = placeOf('place-none', { themeScores: [{ themeId: 'theme-b', value: 0 }] });
    const problem = problemOf([none], {
      unusualPercent: 100,
      party: { members: [memberOf({ themeWeights: [disliked] })] },
    });
    const score = placeScorer(problem, config)(none);

    expect(Object.is(score.total, 0)).toBe(true);
    expect(Object.is(score.byMember[0], 0)).toBe(true);
    expect(Object.is(score.popularity, 0)).toBe(true);
  });
});

describe('what each theme added, for "why it is here"', () => {
  const place = placeOf('place-1', {
    themeScores: [
      { themeId: 'theme-b', value: 400 },
      { themeId: 'theme-a', value: 800 },
      { themeId: 'theme-c', value: 1000 },
      { themeId: 'theme-d', value: 800 },
    ],
  });
  const party = {
    members: [
      memberOf({
        memberId: 'member-1',
        themeWeights: [liked, disliked, { themeId: 'theme-d', value: SCORE_SCALE }],
      }),
      memberOf({ memberId: 'member-2', themeWeights: [{ themeId: 'theme-b', value: -100 }] }),
    ],
  };

  it('lists the themes that added or took something, leading first, ties by identifier', () => {
    expect(themeContributions(party, place, config)).toEqual([
      { feature: 'theme', themeId: 'theme-a', contribution: (ONE * 800) / 1000 },
      { feature: 'theme', themeId: 'theme-d', contribution: (ONE * 800) / 1000 },
      { feature: 'theme', themeId: 'theme-b', contribution: (-ONE * 240) / 1000 },
    ]);
  });

  it('adds up, with the part of popularity, to the score of the Place', () => {
    fc.assert(
      fc.property(planningProblemArbitrary({ maxCandidates: 30 }), (problem) => {
        const score = placeScorer(problem, config);

        for (const candidate of problem.candidates) {
          if (candidate.type !== 'place') continue;
          const { total, byMember, popularity } = score(candidate);
          const themes = themeContributions(problem.party, candidate, config).reduce(
            (sum, theme) => sum + theme.contribution,
            0,
          );

          expect(themes + popularity * problem.party.members.length).toBe(total);
          expect(byMember.reduce((sum, value) => sum + value, 0)).toBe(total);
          expect([total, popularity, ...byMember].every(Number.isSafeInteger)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('the popularity level of a Place', () => {
  /** Eight Places viewed 0, 0, 0, 0, 10, 20, 30 and 40 times. */
  const views = [0, 0, 0, 0, 10, 20, 30, 40];
  const places = views.map((popularity, index) => placeOf(`place-${index}`, { popularity }));

  it('tells apart the most viewed quarter and treats the rest as equal', () => {
    const levels = popularityLevels(places);

    expect(places.map((place) => levels.get(place.placeId))).toEqual([
      0,
      0,
      0,
      0,
      0,
      0,
      SCORE_SCALE / 2,
      SCORE_SCALE,
    ]);
  });

  it('never calls a Place nobody viewed popular, however many of them there are', () => {
    const unknown = Array.from({ length: 12 }, (_, index) => placeOf(`place-${index}`));

    expect([...popularityLevels(unknown).values()].every((level) => level === 0)).toBe(true);
  });

  it('gives Places viewed equally the same level, and leaves a tie at the border out', () => {
    const tied = [5, 5, 5, 9, 9, 9, 9, 9].map((popularity, index) =>
      placeOf(`place-${index}`, { popularity }),
    );

    expect([...popularityLevels(tied).values()].every((level) => level === 0)).toBe(true);
  });

  it('needs at least four Places to have a quarter', () => {
    const three = places.slice(5);

    expect([...popularityLevels(three).values()]).toEqual([0, 0, 0]);
  });

  it('counts Places only, in whatever order they come', () => {
    const problem = problemOf(places);
    const shuffled = reordered(problem, shuffledOrder(places.length, 7));

    expect(new Map(popularityLevels(shuffled.candidates))).toEqual(
      new Map(popularityLevels(problem.candidates)),
    );
  });

  it('is a whole number between nothing and one, and marks at most a quarter', () => {
    fc.assert(
      fc.property(planningProblemArbitrary({ maxCandidates: 40 }), (problem) => {
        const levels = [...popularityLevels(problem.candidates).values()];
        const marked = levels.filter((level) => level > 0);

        expect(levels.every((level) => Number.isInteger(level))).toBe(true);
        expect(levels.every((level) => level >= 0 && level <= SCORE_SCALE)).toBe(true);
        expect(marked.length * 4).toBeLessThanOrEqual(levels.length);
      }),
      { numRuns: 300 },
    );
  });
});

describe('the familiar ↔ unusual setting', () => {
  const places = [0, 0, 0, 40].map((popularity, index) =>
    placeOf(`place-${index}`, { popularity }),
  );
  const mostViewed = places[3] ?? placeOf('missing');
  const unknown = places[0] ?? placeOf('missing');

  const popularityAt = (unusualPercent: number, place = mostViewed, used = config) =>
    placeScorer(problemOf(places, { unusualPercent }), used)(place).popularity;

  it('weighs at full lean as one fully liked theme (planner-2)', () => {
    expect(popularityAt(0)).toBe(ONE);
  });

  it('adds the weight of popularity to the most viewed Place when familiar is asked', () => {
    expect(popularityAt(0)).toBe((config.popularityWeight * ONE) / SCORE_SCALE);
  });

  it('takes the same away when unusual is asked', () => {
    expect(popularityAt(100)).toBe((-config.popularityWeight * ONE) / SCORE_SCALE);
  });

  it('leaves popularity out in the middle', () => {
    expect(popularityAt(50)).toBe(0);
  });

  it('grows evenly between the ends', () => {
    expect(popularityAt(25)).toBe((config.popularityWeight * ONE) / SCORE_SCALE / 2);
    expect(popularityAt(75)).toBe((-config.popularityWeight * ONE) / SCORE_SCALE / 2);
  });

  it('never touches a Place below the most viewed quarter (planner-1)', () => {
    expect(popularityAt(0, unknown, first)).toBe(0);
    expect(popularityAt(100, unknown, first)).toBe(0);
  });

  it('takes from the least known Places for familiar and gives to them for unusual (planner-2)', () => {
    // Three of four tie at the bottom, at the middle of the first three
    // ranks: a third of the way from the middle to the least known.
    expect(popularityAt(0, unknown)).toBe(-333_000);
    expect(popularityAt(100, unknown)).toBe(-popularityAt(0, unknown));
  });

  it('leaves a Place no Source knows in the middle, whatever its value (planner-2)', () => {
    const nobodyKnows = placeOf('place-nobody-knows', { popularity: 40, unknownPopularity: true });
    const problem = (unusualPercent: number) =>
      problemOf([...places, nobodyKnows], { unusualPercent });

    for (const unusualPercent of [0, 100]) {
      expect(placeScorer(problem(unusualPercent), config)(nobodyKnows)).toMatchObject({
        popularity: 0,
        popularityLevel: 0,
      });
    }
  });

  it('is part of the score of every member', () => {
    const problem = problemOf(places, {
      unusualPercent: 0,
      party: { members: [memberOf({ memberId: 'member-1' }), memberOf({ memberId: 'member-2' })] },
    });
    const pull = (config.popularityWeight * ONE) / SCORE_SCALE;

    expect(placeScorer(problem, config)(mostViewed)).toEqual({
      total: 2 * pull,
      byMember: [pull, pull],
      popularity: pull,
      popularityLevel: SCORE_SCALE,
      worth: (2 * ONE * config.worth.ownPercent) / 100 + 2 * pull,
    });
  });
});

describe('the popularity level of a Place among the Places some Source knows (planner-2)', () => {
  const ranked = (candidates: Parameters<typeof popularityLevels>[0]) =>
    popularityLevels(candidates, 'known-rank');

  it('runs from minus one for the least known through the middle to one for the best known', () => {
    const places = [0, 10, 20, 30, 40].map((popularity, index) =>
      placeOf(`place-${index}`, { popularity }),
    );
    const levels = ranked(places);

    expect(places.map((place) => levels.get(place.placeId))).toEqual([
      -SCORE_SCALE,
      -SCORE_SCALE / 2,
      0,
      SCORE_SCALE / 2,
      SCORE_SCALE,
    ]);
  });

  it('gives Places viewed equally the middle of the ranks they hold', () => {
    const places = [5, 5, 9, 9].map((popularity, index) =>
      placeOf(`place-${index}`, { popularity }),
    );
    const levels = ranked(places);

    expect(places.map((place) => levels.get(place.placeId))).toEqual([-666, -666, 666, 666]);
  });

  it('ranks only the Places some Source knows, and puts the others in the middle', () => {
    const places = [
      placeOf('place-low', { popularity: 1 }),
      placeOf('place-high', { popularity: 2 }),
      placeOf('place-unknown-high', { popularity: 1000, unknownPopularity: true }),
      placeOf('place-unknown-low', { popularity: 0, unknownPopularity: true }),
    ];

    expect(ranked(places)).toEqual(
      new Map([
        ['place-low', -SCORE_SCALE],
        ['place-high', SCORE_SCALE],
        ['place-unknown-high', 0],
        ['place-unknown-low', 0],
      ]),
    );
  });

  it('needs two known Places to rank anything', () => {
    const places = [
      placeOf('place-known', { popularity: 7 }),
      placeOf('place-unknown', { popularity: 3, unknownPopularity: true }),
    ];

    expect([...ranked(places).values()]).toEqual([0, 0]);
    expect([...ranked([]).values()]).toEqual([]);
  });

  it('is a whole number from minus one to one, in whatever order the Places come, and at most as many above the middle as known', () => {
    fc.assert(
      fc.property(planningProblemArbitrary({ maxCandidates: 40 }), fc.nat(), (problem, seed) => {
        const levels = ranked(problem.candidates);
        const shuffled = reordered(problem, shuffledOrder(problem.candidates.length, seed));

        expect(new Map(ranked(shuffled.candidates))).toEqual(new Map(levels));
        for (const candidate of problem.candidates) {
          if (candidate.type !== 'place') continue;
          const level = levels.get(candidate.placeId) ?? Number.NaN;
          expect(Number.isSafeInteger(level)).toBe(true);
          expect(Math.abs(level)).toBeLessThanOrEqual(SCORE_SCALE);
          if (candidate.unknownPopularity === true) expect(level).toBe(0);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('the worth of a Place for a request (planner-2)', () => {
  const party = { members: [memberOf()] };
  const visit = (visitSeconds: number, experience: 'inside' | 'outside' = 'outside') => ({
    visitSeconds,
    experience,
  });

  it('weighs a visit by the square root of its time over the reference, one at the reference', () => {
    expect(visitWeight(config, 600)).toBe(10_000);
    expect(visitWeight(config, 2400)).toBe(20_000);
    expect(visitWeight(config, 150)).toBe(5000);
    expect(visitWeight(config, 0)).toBe(0);
    // A day at most, so that every product stays a whole number.
    expect(visitWeight(config, 10 * 86_400)).toBe(visitWeight(config, 86_400));
  });

  it('weighs every visit alike where the configuration names no reference (planner-1)', () => {
    expect(visitWeight(first, 60)).toBe(visitWeight(first, 7200));
    expect(worthOf({ allowInside: true, party }, visit(7200, 'inside'), 700_000, first)).toBe(
      700_000,
    );
  });

  it('is the configured share of one liked theme for each member and the score, times the weight of the visit', () => {
    const own = (ONE * config.worth.ownPercent) / 100;
    expect(own).toBe(ONE / 4);
    expect(worthOf({ allowInside: false, party }, visit(600), 0, config)).toBe(own);
    expect(worthOf({ allowInside: false, party }, visit(2400), 500_000, config)).toBe(
      2 * (own + 500_000),
    );
    expect(
      worthOf(
        {
          allowInside: false,
          party: { members: [memberOf(), memberOf({ memberId: 'member-2' })] },
        },
        visit(600),
        0,
        config,
      ),
    ).toBe(2 * own);
  });

  it('weighs a short visit to a liked Place over a long one to a Place nobody asked for', () => {
    const liked = worthOf({ allowInside: false, party }, visit(600), 900_000, config);
    const hourAtNothing = worthOf({ allowInside: false, party }, visit(3600), 0, config);
    expect(liked).toBeGreaterThan(hourAtNothing);
  });

  it('gains the bonus of the configuration for a visit inside, where the request allows going inside', () => {
    const own = (ONE * config.worth.ownPercent) / 100;
    expect(worthOf({ allowInside: true, party }, visit(600, 'inside'), 0, config)).toBe(
      (own * (100 + config.worth.insideBonusPercent)) / 100,
    );
    expect(worthOf({ allowInside: false, party }, visit(600, 'inside'), 0, config)).toBe(own);
    expect(worthOf({ allowInside: true, party }, visit(600, 'outside'), 0, config)).toBe(own);
  });

  it('stays below nothing for a Place the Party dislikes on balance, and grows more negative with the visit', () => {
    expect(worthOf({ allowInside: true, party }, visit(600), -200_000, config)).toBe(-200_000);
    expect(worthOf({ allowInside: true, party }, visit(2400), -200_000, config)).toBe(-400_000);
  });

  it('grows with the visit, more slowly than the visit, and is a whole number', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 86_400 }),
        fc.integer({ min: 1, max: 86_400 }),
        fc.integer({ min: 0, max: 3_000_000 }),
        fc.boolean(),
        (a, b, total, inside) => {
          const [shorter, longer] = a <= b ? [a, b] : [b, a];
          const worth = (seconds: number) =>
            worthOf(
              { allowInside: true, party },
              visit(seconds, inside ? 'inside' : 'outside'),
              total,
              config,
            );

          expect(Number.isSafeInteger(worth(longer))).toBe(true);
          expect(worth(shorter)).toBeLessThanOrEqual(worth(longer));
          // Twice as long is worth more, and less than twice as much.
          const half = Math.max(1, Math.trunc(shorter / 2));
          expect(worth(2 * half)).toBeGreaterThan(worth(half));
          expect(worth(2 * half)).toBeLessThan(2 * worth(half));
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('the builders of the suite', () => {
  it('build problems the schema accepts', () => {
    const problem = problemOf([placeOf('place-1', { experience: 'inside' })]);

    expect(planningProblemSchema.parse(problem)).toEqual(problem);
  });
});

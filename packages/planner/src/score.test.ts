import { planningProblemSchema, SCORE_SCALE } from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig, type PlannerConfig } from './config.ts';
import { placeScorer, popularityLevels, themeContributions } from './score.ts';
import { memberOf, placeOf, problemOf, reordered, shuffledOrder } from './testing/problems.ts';

const config = currentPlannerConfig;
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

  const popularityAt = (unusualPercent: number, place = mostViewed) =>
    placeScorer(problemOf(places, { unusualPercent }), config)(place).popularity;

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

  it('never touches a Place below the most viewed quarter', () => {
    expect(popularityAt(0, unknown)).toBe(0);
    expect(popularityAt(100, unknown)).toBe(0);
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
    });
  });
});

describe('the builders of the suite', () => {
  it('build problems the schema accepts', () => {
    const problem = problemOf([placeOf('place-1', { experience: 'inside' })]);

    expect(planningProblemSchema.parse(problem)).toEqual(problem);
  });
});

import { latestFinishAt } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import {
  currentPlannerConfig,
  type OptionProfile,
  type PlannerConfig,
  plannerConfigById,
} from './config.ts';
import { profiledProblem, profileOf } from './profile.ts';
import { placeOf, problemOf } from './testing/problems.ts';

const config = currentPlannerConfig;
const problem = problemOf([placeOf('place-1')], {
  timeBudgetSeconds: 7200,
  bufferSeconds: 720,
  unusualPercent: 30,
});
const profile = (overrides: Partial<OptionProfile>): OptionProfile => ({
  character: 'classic',
  unusualShift: 0,
  timeSharePercent: 100,
  ...overrides,
});

describe('the profile of an option', () => {
  it('is that of its number, and of the numbers beyond the last in turn again', () => {
    const characters = [0, 1, 2, 3, 4, 5, 6].map((number) => profileOf(config, number).character);

    expect(characters).toEqual([
      'classic',
      'unusual',
      'relaxed',
      'classic',
      'unusual',
      'relaxed',
      'classic',
    ]);
  });

  it('is turned round for a request that leans to the unusual, where the configuration follows the lean (planner-2)', () => {
    const asked = (unusualPercent: number) =>
      [0, 1, 2].map((number) => profileOf(config, number, { unusualPercent }));

    expect(config.options.followTheLean).toBe(true);
    expect(asked(50)).toEqual(config.options.profiles);
    expect(asked(30)).toEqual(config.options.profiles);
    expect(asked(100)).toEqual([
      { character: 'unusual', unusualShift: 0, timeSharePercent: 100 },
      { character: 'classic', unusualShift: -50, timeSharePercent: 100 },
      { character: 'relaxed', unusualShift: 0, timeSharePercent: 75 },
    ]);
    // The first version takes the profiles as they are.
    const first = { ...config, options: { ...config.options, followTheLean: false } };
    expect(profileOf(first, 0, { unusualPercent: 100 })).toBe(config.options.profiles[0]);
  });

  it('is refused by a configuration that has none', () => {
    const empty = { ...config, options: { ...config.options, profiles: [] } };

    expect(() => profileOf(empty, 0)).toThrow('no profile');
  });
});

describe('the problem as an option plans it', () => {
  it('is the request itself for a profile that changes nothing', () => {
    expect(profiledProblem(problem, profile({}), true)).toEqual(problem);
  });

  it('shifts the familiar ↔ unusual setting and keeps it on its scale', () => {
    const shifted = (unusualShift: number, unusualPercent = 30) =>
      profiledProblem({ ...problem, unusualPercent }, profile({ unusualShift }), false)
        .unusualPercent;

    expect(shifted(50)).toBe(80);
    expect(shifted(-20)).toBe(10);
    expect(shifted(-50)).toBe(0);
    expect(shifted(50, 70)).toBe(100);
  });

  it('never lets the classic profile lean away from views, nor the unusual one toward them', () => {
    for (let unusualPercent = 0; unusualPercent <= 100; unusualPercent += 5) {
      const asked = { ...problem, unusualPercent };
      for (let number = 0; number < config.options.profiles.length; number += 1) {
        const profile = profileOf(config, number, asked);
        const planned = profiledProblem(asked, profile, false).unusualPercent;

        if (profile.character === 'classic') expect(planned).toBeLessThanOrEqual(50);
        if (profile.character === 'unusual') expect(planned).toBeGreaterThanOrEqual(50);
      }
    }
  });

  it('plans the first option as the request leans, for each setting of "Which places" (planner-2)', () => {
    const firstLean = (unusualPercent: number, used = config as PlannerConfig | undefined) => {
      const asked = { ...problem, unusualPercent };
      if (used === undefined) throw new Error('No such configuration.');
      return profiledProblem(asked, profileOf(used, 0, asked), false).unusualPercent;
    };

    expect([0, 50, 100].map((unusualPercent) => firstLean(unusualPercent))).toEqual([0, 50, 100]);
    // The first version planned the first two at the familiar end, the third in the middle.
    expect(
      [0, 50, 100].map((unusualPercent) =>
        firstLean(unusualPercent, plannerConfigById('planner-1')),
      ),
    ).toEqual([0, 0, 50]);
  });

  it('takes its share of the usable time when tight, the buffer left as it is', () => {
    const tight = profiledProblem(problem, profile({ timeSharePercent: 75 }), true);

    expect(tight.bufferSeconds).toBe(720);
    expect(latestFinishAt(tight) - tight.startAt).toBe((6480 * 3) / 4);
    // The share is rounded up to a whole second.
    const odd = profiledProblem(
      { ...problem, timeBudgetSeconds: 721 + 720 },
      profile({ timeSharePercent: 75 }),
      true,
    );
    expect(latestFinishAt(odd) - odd.startAt).toBe(541);
  });

  it('takes the whole time when not tight, and has none to share where the buffer is all of it', () => {
    const relaxed = profile({ timeSharePercent: 75 });

    expect(profiledProblem(problem, relaxed, false).timeBudgetSeconds).toBe(7200);
    expect(
      profiledProblem({ ...problem, timeBudgetSeconds: 300 }, relaxed, true).timeBudgetSeconds,
    ).toBe(300);
  });

  it('changes nothing else of the request', () => {
    const planned = profiledProblem(
      problem,
      profile({ unusualShift: 50, timeSharePercent: 75 }),
      true,
    );

    expect({ ...planned, unusualPercent: 30, timeBudgetSeconds: 7200 }).toEqual(problem);
  });
});

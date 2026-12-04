import {
  type PlannedRoute,
  type PlanningProblem,
  SCORE_SCALE,
  type StopReason,
  stopReasonSchema,
} from '@promenade/contracts';
import { planningProblemArbitrary } from '@promenade/contracts/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import { planFirstOptions, planRoute } from './plan-route.ts';
import { preselectCandidates } from './preselect.ts';
import {
  memberOf,
  placeOf,
  problemOf,
  townProblem,
  withCurrentConfig,
} from './testing/problems.ts';
import { reasonsOf } from './why.ts';

const config = currentPlannerConfig;
/** A liked theme at a Place that fits it fully, at the scale of the configuration. */
const ONE = config.scoreScale;
/** What the most viewed Place gains from one member at a request fully familiar. */
const VIEWS = (config.popularityWeight * ONE) / SCORE_SCALE;

const liking = (...themeIds: string[]) =>
  memberOf({ themeWeights: themeIds.map((themeId) => ({ themeId, value: 1000 })) });
const about = (...themes: (readonly [string, number])[]) =>
  themes.map(([themeId, value]) => ({ themeId, value }));

/** Four Places nobody looks up and one that everybody does, which is the only popular one. */
function town(
  place: Parameters<typeof placeOf>[1],
  overrides: Parameters<typeof problemOf>[1] = {},
): PlanningProblem {
  return problemOf(
    [
      placeOf('place-1', place),
      placeOf('place-famous', { popularity: 90_000 }),
      placeOf('place-x'),
      placeOf('place-y'),
      placeOf('place-z'),
    ],
    overrides,
  );
}

/** "Why it is here" of a Place of the problem, as the problem is given. */
function whyOf(problem: PlanningProblem, placeId = 'place-1'): StopReason[] {
  const entry = preselectCandidates(problem, config).places.find(
    (candidate) => candidate.place.placeId === placeId,
  );
  if (entry === undefined) throw new Error(`"${placeId}" is not preselected.`);
  return reasonsOf(problem, entry, config);
}

describe('"why it is here" (RTE-9)', () => {
  it('names the themes that added most to the score, the leading one first, as many as configured', () => {
    const problem = town(
      {
        themeScores: about(['theme-a', 400], ['theme-b', 900], ['theme-c', 800], ['theme-d', 700]),
      },
      { party: { members: [liking('theme-a', 'theme-b', 'theme-d')] } },
    );

    expect(whyOf(problem)).toEqual([
      { feature: 'theme', themeId: 'theme-b', contribution: (ONE * 900) / 1000 },
      { feature: 'theme', themeId: 'theme-d', contribution: (ONE * 700) / 1000 },
    ]);
    expect(config.reasons.themes).toBe(2);
    expect(
      reasonsOf(
        problem,
        preselectCandidates(problem, config).places[0] ?? expect.fail('no Place'),
        { ...config, reasons: { themes: 1 } },
      ),
    ).toHaveLength(1);
  });

  it('never names a theme that took from the score, nor one the Party is neutral about', () => {
    const problem = town(
      { themeScores: about(['theme-a', 300], ['theme-b', 900], ['theme-c', 900]) },
      {
        party: {
          members: [
            memberOf({
              themeWeights: [
                { themeId: 'theme-a', value: 1000 },
                { themeId: 'theme-b', value: -1000 },
              ],
            }),
          ],
        },
      },
    );

    expect(whyOf(problem)).toEqual([
      { feature: 'theme', themeId: 'theme-a', contribution: (ONE * 300) / 1000 },
    ]);
  });

  it('adds a theme up over the members of the Party', () => {
    const problem = town(
      { themeScores: about(['theme-a', 500]) },
      {
        party: {
          members: [
            liking('theme-a'),
            memberOf({ memberId: 'member-2', themeWeights: [{ themeId: 'theme-a', value: 400 }] }),
          ],
        },
      },
    );

    expect(whyOf(problem)).toEqual([
      { feature: 'theme', themeId: 'theme-a', contribution: (ONE * 700) / 1000 },
    ]);
  });

  it('says "popular" of a most viewed Place in a request that leans to the familiar, with what the views added', () => {
    const familiar = town({}, { unusualPercent: 0 });

    expect(whyOf(familiar, 'place-famous')).toEqual([{ feature: 'popular', contribution: VIEWS }]);
    // Half the lean, half the part.
    expect(whyOf({ ...familiar, unusualPercent: 25 }, 'place-famous')).toEqual([
      { feature: 'popular', contribution: VIEWS / 2 },
    ]);
    // Once for each member, as it is in the score.
    const two = { members: [memberOf(), memberOf({ memberId: 'member-2' })] };
    expect(whyOf({ ...familiar, party: two }, 'place-famous')).toEqual([
      { feature: 'popular', contribution: 2 * VIEWS },
    ]);
  });

  it('says "off the beaten path" of a Place few look up in a request that leans to the unusual, with what the views would have cost', () => {
    const unusual = town({}, { unusualPercent: 100 });

    expect(whyOf(unusual)).toEqual([{ feature: 'off-the-beaten-path', contribution: VIEWS }]);
    expect(whyOf({ ...unusual, unusualPercent: 75 })).toEqual([
      { feature: 'off-the-beaten-path', contribution: VIEWS / 2 },
    ]);
  });

  it('puts the feature of popularity among the themes by what it added', () => {
    const themes = about(['theme-a', 900], ['theme-b', 100]);
    const party = { members: [liking('theme-a', 'theme-b')] };
    const strong = { feature: 'theme', themeId: 'theme-a', contribution: (ONE * 900) / 1000 };
    const weak = { feature: 'theme', themeId: 'theme-b', contribution: (ONE * 100) / 1000 };

    const famous = problemOf(
      [
        placeOf('place-1', { themeScores: themes, popularity: 90_000 }),
        placeOf('place-x'),
        placeOf('place-y'),
        placeOf('place-z'),
      ],
      { party, unusualPercent: 0 },
    );
    expect(whyOf(famous)).toEqual([strong, { feature: 'popular', contribution: VIEWS }, weak]);

    const hidden = town({ themeScores: themes }, { party, unusualPercent: 100 });
    expect(whyOf(hidden)).toEqual([
      strong,
      { feature: 'off-the-beaten-path', contribution: VIEWS },
      weak,
    ]);
    // A theme that added exactly as much stays before it.
    const level = town(
      { themeScores: about(['theme-a', config.popularityWeight]) },
      { party, unusualPercent: 100 },
    );
    expect(whyOf(level).map((reason) => reason.feature)).toEqual(['theme', 'off-the-beaten-path']);
  });

  it('says neither where the request leans neither way', () => {
    const problem = town(
      { themeScores: about(['theme-a', 500]) },
      { party: { members: [liking('theme-a')] }, unusualPercent: 50 },
    );

    expect(whyOf(problem).map((reason) => reason.feature)).toEqual(['theme']);
  });

  it('leads with "pinned" where the person put the Place on the Route themselves', () => {
    const problem = town(
      { themeScores: about(['theme-a', 500]) },
      { party: { members: [liking('theme-a')] }, pinnedPlaceIds: ['place-1', 'place-x'] },
    );

    expect(whyOf(problem)).toEqual([
      { feature: 'pinned' },
      { feature: 'theme', themeId: 'theme-a', contribution: (ONE * 500) / 1000 },
    ]);
    expect(whyOf(problem, 'place-x')).toEqual([{ feature: 'pinned' }]);
  });

  it('gives a Place nothing speaks for the one fact there is about it, with a contribution that is not positive', () => {
    // On the Route because time was free: no liked theme, and no lean that helps it.
    expect(whyOf(town({}, { unusualPercent: 50 }))).toEqual([
      { feature: 'off-the-beaten-path', contribution: 0 },
    ]);
    expect(whyOf(town({}, { unusualPercent: 0 }))).toEqual([
      { feature: 'off-the-beaten-path', contribution: 0 },
    ]);
    expect(whyOf(town({}, { unusualPercent: 50 }), 'place-famous')).toEqual([
      { feature: 'popular', contribution: 0 },
    ]);
    // Its views count against it here, and it is on the Route all the same.
    expect(whyOf(town({}, { unusualPercent: 100 }), 'place-famous')).toEqual([
      { feature: 'popular', contribution: -VIEWS },
    ]);
  });

  it('says nothing of popularity where the configuration gives it no weight', () => {
    const weightless = { ...config, popularityWeight: 0 };
    const problem = town({}, { unusualPercent: 100 });
    const entry = preselectCandidates(problem, weightless).places.find(
      (candidate) => candidate.place.placeId === 'place-1',
    );

    expect(entry === undefined ? [] : reasonsOf(problem, entry, weightless)).toEqual([
      { feature: 'off-the-beaten-path', contribution: 0 },
    ]);
  });
});

describe('every stop of every option', () => {
  const reasonsOfRoutes = (routes: readonly PlannedRoute[]): StopReason[][] =>
    routes.flatMap((route) =>
      route.stops.flatMap((stop) => (stop.type === 'place' ? [[...stop.why]] : [])),
    );

  /** At least one feature, each in the shape of the contract, none given twice. */
  const check = (problem: PlanningProblem): number => {
    const answer = planFirstOptions(problem);
    const further = planRoute({ ...problem, optionNumber: 3 });
    const routes = [
      ...(answer.outcome === 'options' ? answer.routes : []),
      ...(further.outcome === 'route' ? [further.route] : []),
    ];
    const pinned = new Set(problem.pinnedPlaceIds);

    for (const route of routes) {
      for (const stop of route.stops) {
        if (stop.type !== 'place') continue;

        expect(stop.why.length).toBeGreaterThan(0);
        for (const reason of stop.why) expect(stopReasonSchema.parse(reason)).toEqual(reason);

        const features = stop.why.map((reason) =>
          reason.feature === 'theme' ? `theme ${reason.themeId}` : reason.feature,
        );
        expect(new Set(features).size).toBe(features.length);
        expect(features.includes('pinned')).toBe(pinned.has(stop.placeId));
        if (pinned.has(stop.placeId)) expect(features[0]).toBe('pinned');
        expect(features.includes('popular') && features.includes('off-the-beaten-path')).toBe(
          false,
        );
      }
    }
    return reasonsOfRoutes(routes).length;
  };

  it('has at least one "why" feature', () => {
    let stops = 0;
    fc.assert(
      fc.property(
        planningProblemArbitrary({ maxCandidates: 24 }).map(withCurrentConfig),
        (problem) => {
          stops += check(problem);
        },
      ),
      { numRuns: 1000 },
    );
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0x7fffffff }).map(townProblem), (problem) => {
        stops += check(problem);
      }),
      { numRuns: 100 },
    );

    expect(stops).toBeGreaterThan(1000);
  }, 240_000);

  it('uses every feature of the contract somewhere in the generated problems', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 60; seed += 1) {
      const answer = planFirstOptions(townProblem(seed));
      if (answer.outcome !== 'options') continue;
      for (const why of reasonsOfRoutes(answer.routes)) {
        for (const reason of why) seen.add(reason.feature);
      }
    }

    // A record of the features, so that one added to the contract has to be added here.
    const features: Readonly<Record<StopReason['feature'], true>> = {
      theme: true,
      popular: true,
      'off-the-beaten-path': true,
      'on-the-way': true,
      pinned: true,
    };
    expect([...seen].sort()).toEqual(Object.keys(features).sort());
  }, 120_000);
});

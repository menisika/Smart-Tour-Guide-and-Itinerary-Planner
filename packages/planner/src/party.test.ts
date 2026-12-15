import {
  type PartyMember,
  partyRanking,
  partyShares,
  type PlannedRoute,
  type PlanningProblem,
  SCORE_SCALE,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';
import { describe, expect, it } from 'vitest';

import { currentPlannerConfig } from './config.ts';
import {
  leaningProblem,
  owedMember,
  placesOfRoute,
  servableMembers,
  servesParty,
} from './party.ts';
import { planFirstOptions } from './plan-route.ts';
import { memberOf, placeOf, problemOf } from './testing/problems.ts';

const LIKED = SCORE_SCALE;

/** A Place that is all about these themes, of a category of its own. */
const placeFor = (
  placeId: string,
  themes: readonly string[],
  extra: Parameters<typeof placeOf>[1] = {},
) =>
  placeOf(placeId, {
    kind: `kind-${themes[0] ?? 'none'}`,
    category: `category-${themes[0] ?? 'none'}`,
    themeScores: themes.map((themeId) => ({ themeId, value: SCORE_SCALE })),
    ...extra,
  });

const likes = (memberId: string, themes: readonly string[], more: Partial<PartyMember> = {}) =>
  memberOf({
    memberId,
    themeWeights: themes.map((themeId) => ({ themeId, value: LIKED })),
    ...more,
  });

/**
 * A town in which the sum of the members' scores leans to one member: each
 * gallery holds two themes Anya likes, each park one theme Boris likes.
 */
const galleries = Array.from({ length: 6 }, (_, index) =>
  placeFor(`gallery-${index + 1}`, ['art', 'history']),
);
const parks = Array.from({ length: 3 }, (_, index) => placeFor(`park-${index + 1}`, ['nature']));
const bars = Array.from({ length: 3 }, (_, index) =>
  placeFor(`bar-${index + 1}`, ['nightlife'], { flags: { alcohol: true } }),
);

const anya = likes('anya', ['art', 'history']);
const boris = likes('boris', ['nature']);

const withConfig = (problem: PlanningProblem, plannerConfigId: string): PlanningProblem => ({
  ...problem,
  versions: { ...problem.versions, plannerConfigId },
});

function routesOf(problem: PlanningProblem): readonly PlannedRoute[] {
  const answer = planFirstOptions(problem);
  if (answer.outcome !== 'options') throw new Error(`No Route: ${answer.reason}.`);
  return answer.routes;
}

describe('a Party of several members (PTY-7; ADR-0006, point 4)', () => {
  const party = problemOf([...galleries, ...parks], {
    party: { members: [anya, boris] },
    timeBudgetSeconds: 5400,
  });

  it('serves the least satisfied member better than the sum of the scores does', () => {
    const bySum = routesOf(withConfig(party, 'planner-2'))[0];
    const byParty = routesOf(party)[0];
    if (bySum === undefined || byParty === undefined) throw new Error('No first option.');

    const before = partyRanking(party.party.members, placesOfRoute(party, bySum));
    const after = partyRanking(party.party.members, placesOfRoute(party, byParty));

    // The least satisfied member gets more; the total may give way to it.
    expect(after[0]).toBeGreaterThan(before[0] ?? 0);
  });

  it('breaks a tie of the least satisfied member by the total', () => {
    // Both members like the same theme: whatever the Route, they get the same, and the total decides.
    const same = problemOf([...galleries, ...parks], {
      party: { members: [anya, likes('vera', ['art', 'history'])] },
      timeBudgetSeconds: 5400,
    });
    const route = routesOf(same)[0];
    if (route === undefined) throw new Error('No first option.');
    const shares = partyShares(same.party.members, placesOfRoute(same, route));

    expect(shares.every((share) => !share.least)).toBe(true);
    expect(placesOfRoute(same, route).every((place) => place.placeId.startsWith('gallery'))).toBe(
      true,
    );
  });

  it('gives each member an option that leans their way', () => {
    const routes = routesOf(party);
    const sharesOf = (route: PlannedRoute) =>
      partyShares(party.party.members, placesOfRoute(party, route));
    const bestFor = (memberId: string) =>
      Math.max(
        ...routes.map(
          (route) =>
            sharesOf(route).find((share) => share.memberId === memberId)?.satisfaction ?? 0,
        ),
      );

    expect(routes.length).toBeGreaterThanOrEqual(2);
    // Boris likes one theme; some option gives him more than one park.
    expect(bestFor('boris')).toBeGreaterThanOrEqual(2 * LIKED);
    expect(bestFor('anya')).toBeGreaterThanOrEqual(4 * LIKED);
  });

  it("keeps every member's Dealbreakers, and names who gets least when one only likes what another rules out", () => {
    // §4.8, acceptance: Gleb likes bars only; Dasha rules out alcohol.
    const gleb = likes('gleb', ['nightlife']);
    const dasha = memberOf({ memberId: 'dasha', dealbreakers: ['no-alcohol'] });
    const conflict = problemOf([...galleries, ...parks, ...bars], {
      party: { members: [anya, boris, gleb, dasha] },
      timeBudgetSeconds: 5400,
    });
    const routes = routesOf(conflict);

    for (const route of routes) {
      expect(verifyRoute(conflict, route)).toEqual([]);
      const places = placesOfRoute(conflict, route);
      expect(places.some((place) => place.flags.alcohol)).toBe(false);
      const least = partyShares(conflict.party.members, places).filter((share) => share.least);
      expect(least.map((share) => share.memberId)).toContain('gleb');
    }
    // Nothing can serve Gleb; the first option still serves the next least, and names Gleb alone.
    const first = routesOf(conflict)[0];
    if (first === undefined) throw new Error('No first option.');
    const shares = partyShares(conflict.party.members, placesOfRoute(conflict, first));
    expect(shares.filter((share) => share.least).map((share) => share.memberId)).toEqual(['gleb']);
    expect(owedMember(conflict, [{ route: first }])).not.toBe('gleb');
  });

  it('plans a Party of one exactly as the second version did', () => {
    const solo = problemOf([...galleries, ...parks], {
      party: { members: [anya] },
      timeBudgetSeconds: 5400,
    });
    const strip = (routes: readonly PlannedRoute[]) => JSON.stringify(routes);

    expect(strip(routesOf(solo))).toBe(strip(routesOf(withConfig(solo, 'planner-2'))));
    expect(servesParty(currentPlannerConfig, solo)).toBe(false);
  });

  it('plans a Party in which one member likes something as a Party of one', () => {
    const one = problemOf([...galleries, ...parks], {
      party: { members: [anya, memberOf({ memberId: 'neutral' })] },
    });

    expect(servesParty(currentPlannerConfig, one)).toBe(false);
    expect(servesParty(currentPlannerConfig, party)).toBe(true);
  });

  it('is the same Party plan however often it is asked', () => {
    const first = JSON.stringify(routesOf(party));
    for (let round = 0; round < 5; round += 1) expect(JSON.stringify(routesOf(party))).toBe(first);
  });
});

describe('the helpers of the Party rounds', () => {
  it('knows whom no Place the Party may visit can serve', () => {
    const conflict = problemOf([...parks, ...bars], {
      party: {
        members: [
          boris,
          likes('gleb', ['nightlife']),
          memberOf({ memberId: 'dasha', dealbreakers: ['no-alcohol'] }),
        ],
      },
    });

    expect([...servableMembers(conflict)]).toEqual(['boris']);
  });

  it('leans the weights of a member by a share of their own, liked and disliked alike', () => {
    const problem = problemOf([], {
      party: {
        members: [
          memberOf({
            memberId: 'm',
            themeWeights: [
              { themeId: 'a', value: 1000 },
              { themeId: 'b', value: -500 },
            ],
          }),
          memberOf({ memberId: 'n', themeWeights: [{ themeId: 'a', value: 300 }] }),
        ],
      },
    });
    const leaned = leaningProblem(problem, new Map([['m', 100]]));

    expect(leaned.party.members[0]?.themeWeights).toEqual([
      { themeId: 'a', value: 2000 },
      { themeId: 'b', value: -1000 },
    ]);
    expect(leaned.party.members[1]).toBe(problem.party.members[1]);
    expect(leaningProblem(problem, new Map())).toBe(problem);
  });

  it('owes the next option to the member the options before served least', () => {
    const problem = problemOf([...galleries, ...parks], { party: { members: [anya, boris] } });
    const route: PlannedRoute = {
      origin: 'planner',
      travelMode: 'foot',
      optionNumber: 0,
      character: 'classic',
      startAt: 0,
      stops: [
        {
          type: 'place',
          placeId: 'gallery-1',
          arriveAt: 0,
          visitStartAt: 0,
          departAt: 0,
          warnings: [],
          why: [],
        },
      ],
      legs: [{ travelSeconds: 0 }, { travelSeconds: 0 }],
      finishAt: 0,
    };

    expect(owedMember(problem, [{ route }])).toBe('boris');
  });
});

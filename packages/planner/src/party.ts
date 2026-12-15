import {
  hasStake,
  memberSatisfaction,
  partyRanking,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningProblem,
} from '@promenade/contracts';

import type { PlannerConfig } from './config.ts';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/**
 * True when the problem is planned as a Party (`PTY-7`; ADR-0006, point 4):
 * the configuration says how, and at least two members like something. With
 * fewer, the least satisfied member is the only one with a stake or nobody,
 * and the sum the search weighs already serves them.
 */
export function servesParty(config: PlannerConfig, problem: PlanningProblem): boolean {
  if (config.party === null) return false;
  let staked = 0;
  for (const member of problem.party.members) if (hasStake(member)) staked += 1;
  return staked >= 2;
}

/**
 * The problem with the theme weights of some members leaned on: each member
 * named in `boosts` has every weight grown by that many per cent of itself,
 * rounded toward zero. Liked and disliked themes grow alike — what the member
 * wants and what they would rather not both count for more.
 */
export function leaningProblem(
  problem: PlanningProblem,
  boosts: ReadonlyMap<string, number>,
): PlanningProblem {
  if (boosts.size === 0) return problem;
  return {
    ...problem,
    party: {
      members: problem.party.members.map((member) => {
        const boost = boosts.get(member.memberId) ?? 0;
        if (boost === 0) return member;
        return {
          ...member,
          themeWeights: member.themeWeights.map((theme) => ({
            themeId: theme.themeId,
            value: Math.trunc((theme.value * (PERCENT + boost)) / PERCENT),
          })),
        };
      }),
    },
  };
}

/** The Places of a Route as the problem states them. */
export function placesOfRoute(problem: PlanningProblem, route: PlannedRoute): PlaceCandidate[] {
  const byId = new Map<string, PlaceCandidate>();
  for (const candidate of problem.candidates) {
    if (candidate.type === 'place') byId.set(candidate.placeId, candidate);
  }
  return route.stops.flatMap((stop) => {
    if (stop.type !== 'place') return [];
    const place = byId.get(stop.placeId);
    return place === undefined ? [] : [place];
  });
}

/**
 * The members with a stake whom some Place the problem may hold could give
 * something: a Place that no member's Dealbreaker rules out scores for a
 * theme they like. A member who only likes what another member rules out —
 * bars, in a Party with someone who rules out alcohol — gets nothing from any
 * Route, and leaning to them would change nothing (§4.8, acceptance).
 */
export function servableMembers(problem: PlanningProblem): ReadonlySet<string> {
  const dealbreakers = new Set(problem.party.members.flatMap((member) => member.dealbreakers));
  const allowed = problem.candidates.filter(
    (candidate): candidate is PlaceCandidate =>
      candidate.type === 'place' &&
      !(
        (dealbreakers.has('no-alcohol') && candidate.flags.alcohol) ||
        (dealbreakers.has('no-inside') && candidate.flags.inside) ||
        (dealbreakers.has('no-stairs') && candidate.flags.stairs) ||
        (dealbreakers.has('no-paid-entry') && candidate.flags.paidEntry) ||
        (dealbreakers.has('no-religious') && candidate.flags.religious) ||
        (dealbreakers.has('no-cemeteries-or-memorials') && candidate.flags.cemeteryOrMemorial)
      ),
  );
  const servable = new Set<string>();
  for (const member of problem.party.members) {
    if (!hasStake(member)) continue;
    if (allowed.some((place) => memberSatisfaction(member, [place]) > 0)) {
      servable.add(member.memberId);
    }
  }
  return servable;
}

/**
 * The member with a stake whom the options before served least, among those
 * some Place could serve: the one whose best satisfaction among the options
 * is the lowest, the earlier member of the Party on a tie. An option after
 * the first leans to them (§4.8, rules: each member finds an option that
 * leans their way).
 */
export function owedMember(
  problem: PlanningProblem,
  earlier: readonly { readonly route: PlannedRoute }[],
): string | null {
  const servable = servableMembers(problem);
  const placesOf = earlier.map((option) => placesOfRoute(problem, option.route));
  let owed: string | null = null;
  let lowest = Number.MAX_SAFE_INTEGER;
  for (const member of problem.party.members) {
    if (!servable.has(member.memberId)) continue;
    let best = Number.MIN_SAFE_INTEGER;
    for (const places of placesOf) best = Math.max(best, memberSatisfaction(member, places));
    if (best < lowest) {
      lowest = best;
      owed = member.memberId;
    }
  }
  return owed;
}

/**
 * What the rounds of a Party compare a Route by, as numbers compared in turn,
 * the greater better: the Party objective of `contracts` (`partyRanking`) —
 * the members with a stake from the least satisfied up, then the total —,
 * with the satisfaction of `owed` before it for an option that leans to
 * them.
 *
 * And the member a next round leans to: of the members some Place could
 * serve, the one the Route serves least — `null` where they all get the same.
 */
export function partyKey(
  problem: PlanningProblem,
  route: PlannedRoute,
  owed: string | null,
  servable: ReadonlySet<string> = servableMembers(problem),
): { readonly key: readonly number[]; readonly least: string | null } {
  const members = problem.party.members;
  const places = placesOfRoute(problem, route);
  let leaned = 0;
  let least: string | null = null;
  let lowest = Number.MAX_SAFE_INTEGER;
  let highest = Number.MIN_SAFE_INTEGER;
  for (const member of members) {
    if (member.memberId !== owed && !servable.has(member.memberId)) continue;
    const satisfaction = memberSatisfaction(member, places);
    if (member.memberId === owed) leaned = satisfaction;
    if (!servable.has(member.memberId)) continue;
    highest = Math.max(highest, satisfaction);
    if (satisfaction < lowest) {
      lowest = satisfaction;
      least = member.memberId;
    }
  }
  const ranking = partyRanking(members, places);
  return {
    key: owed === null ? ranking : [leaned, ...ranking],
    least: lowest < highest ? least : null,
  };
}

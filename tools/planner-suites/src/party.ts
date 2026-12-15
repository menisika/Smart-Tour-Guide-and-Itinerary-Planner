/**
 * The Party suite (`PTY-7`, `PTY-8`; ADR-0006, points 4 and 9; ADR-0027,
 * point 1): over generated Parties of two to five members, each with their
 * own Dealbreakers, no Route the planner offers holds a Place that any
 * member's Dealbreaker rules out — checked here on the flags of the Places
 * themselves, apart from the verifier —, and every Route the verifier
 * accepts.
 *
 * And the conflict of §4.8, acceptance, generated: one member likes only a
 * theme that no Place holds without breaking another member's Dealbreaker.
 * No option holds such a Place, and every option names that member among
 * those who get least, where the members with a stake do not all get the
 * same.
 *
 * Like the other suites it reads the problem and the answers of a planner,
 * and nothing else of it.
 */
import {
  dealbreakerFlags,
  FIRST_OPTIONS,
  type PlaceCandidate,
  type PlannedRoute,
  type PlanningProblem,
  partyShares,
  SCORE_SCALE,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';

import type { Planner } from './acceptance.ts';
import {
  cleared,
  HOUR,
  memberArbitrary,
  MINUTE,
  problemOf,
  THEME_IDS,
  townArbitrary,
  type TownSpec,
} from './town.ts';

/** The seed of the generated Parties. */
export const PARTY_SEED = 20_261_214;

/** What the suite finds wrong with the answers to one Party. */
export const partyFindingKinds = [
  /** An offered Route holds a Place that a member's Dealbreaker rules out. */
  'dealbreaker-broken',
  /** The verifier rejects an offered Route. */
  'rejected',
  /** The member who can be served by nothing is not named among those who get least. */
  'least-not-named',
] as const;
export type PartyFindingKind = (typeof partyFindingKinds)[number];

export interface PartyFinding {
  readonly kind: PartyFindingKind;
  readonly optionNumber: number;
  readonly detail: string;
}

/** What one Party gave: its findings, and how many Routes were looked at. */
export interface PartyResult {
  readonly findings: readonly PartyFinding[];
  readonly routes: number;
}

/** A Party of two to five members, with up to two Dealbreakers each. */
export const partyTownArbitrary: fc.Arbitrary<TownSpec> = townArbitrary({
  places: { min: 6, max: 30 },
  members: { min: 2, max: 5 },
  budgetSeconds: { min: 90 * MINUTE, max: 5 * HOUR },
  member: memberArbitrary({ min: 0, max: 2 }),
}).map((town) => ({ ...town, pinned: [], optionNumber: 0 }));

/** The theme the member in conflict likes, which no other member is drawn to like. */
const CONFLICT_THEME = 'theme-conflict';

/**
 * The conflict of §4.8, acceptance: the first member likes only
 * `CONFLICT_THEME`, every Place that holds it serves alcohol, and the second
 * member rules alcohol out. The others like what they were drawn to like and
 * dislike nothing — none of them can get less than nothing, less than the
 * member nothing serves —, and about a third of the Places are cleared for
 * them.
 */
export const conflictTownArbitrary: fc.Arbitrary<TownSpec> = fc
  .tuple(partyTownArbitrary, fc.array(fc.nat(2), { minLength: 30, maxLength: 30 }))
  .map(([town, draws]) => ({
    ...town,
    members: town.members.map((member, index) =>
      index === 0
        ? { ...member, themeWeights: [{ themeId: CONFLICT_THEME, value: SCORE_SCALE }] }
        : {
            ...member,
            themeWeights: member.themeWeights.filter((theme) => theme.value > 0),
            ...(index === 1 && { dealbreakers: ['no-alcohol' as const] }),
          },
    ),
    places: town.places.map((place, index) => {
      const draw = draws[index] ?? 0;
      if (draw === 0) {
        // A bar: what the first member likes, and nobody else may visit.
        return {
          ...cleared(place),
          flags: { ...cleared(place).flags, alcohol: true },
          themeScores: [{ themeId: CONFLICT_THEME, value: SCORE_SCALE }],
        };
      }
      // Anything else; the conflict theme is not held without alcohol.
      const kept = draw === 1 ? cleared(place) : place;
      return { ...kept, flags: { ...kept.flags, alcohol: false } };
    }),
  }));

/** The Places of a Route, as the problem states them. */
function placesOf(problem: PlanningProblem, route: PlannedRoute): PlaceCandidate[] {
  const byId = new Map(
    problem.candidates.flatMap((candidate) =>
      candidate.type === 'place' ? [[candidate.placeId, candidate] as const] : [],
    ),
  );
  return route.stops.flatMap((stop) => {
    const place = stop.type === 'place' ? byId.get(stop.placeId) : undefined;
    return place === undefined ? [] : [place];
  });
}

/**
 * The first options of a Party, and what the suite finds in them. With
 * `inConflict`, the member who likes only what another rules out: every
 * option must name them among those who get least, unless the members with
 * a stake all get the same.
 */
export function checkParty(
  planner: Planner,
  problem: PlanningProblem,
  inConflict: string | null = null,
): PartyResult {
  const findings: PartyFinding[] = [];
  let routes = 0;
  const ruledOut = new Set(problem.party.members.flatMap((member) => member.dealbreakers));

  for (let optionNumber = 0; optionNumber < FIRST_OPTIONS; optionNumber += 1) {
    const answer = planner({ ...problem, optionNumber });
    if (answer.outcome !== 'route') continue;
    routes += 1;
    const route = answer.route;
    const places = placesOf(problem, route);

    for (const place of places) {
      for (const dealbreaker of ruledOut) {
        if (place.flags[dealbreakerFlags[dealbreaker]]) {
          findings.push({
            kind: 'dealbreaker-broken',
            optionNumber,
            detail: `${place.placeId} breaks ${dealbreaker}`,
          });
        }
      }
    }
    const violations = verifyRoute(problem, route);
    if (violations.length > 0) {
      findings.push({
        kind: 'rejected',
        optionNumber,
        detail: violations.map((violation) => violation.code).join(', '),
      });
    }

    if (inConflict !== null) {
      const shares = partyShares(problem.party.members, places);
      const staked = shares.filter((share) =>
        problem.party.members.some(
          (member) =>
            member.memberId === share.memberId && member.themeWeights.some((w) => w.value > 0),
        ),
      );
      const allSame = staked.every((share) => share.satisfaction === staked[0]?.satisfaction);
      const named = shares.some((share) => share.memberId === inConflict && share.least);
      if (!allSame && !named) {
        findings.push({
          kind: 'least-not-named',
          optionNumber,
          detail: `${inConflict} is not named among those who get least`,
        });
      }
    }
  }
  return { findings, routes };
}

/** The generated Parties of the suite, the same on every machine. */
export function sampleParties(seed: number, count: number): PlanningProblem[] {
  return fc.sample(partyTownArbitrary, { seed, numRuns: count }).map(problemOf);
}

/** The generated conflicts of the suite, the same on every machine. */
export function sampleConflicts(seed: number, count: number): PlanningProblem[] {
  return fc.sample(conflictTownArbitrary, { seed, numRuns: count }).map(problemOf);
}

/** The member who likes only what another rules out, in a problem of {@link sampleConflicts}. */
export const CONFLICT_MEMBER = 'member-1';

// The themes the drawn members may like never include the conflict theme.
if (THEME_IDS.includes(CONFLICT_THEME)) throw new Error('The conflict theme is drawn for others.');

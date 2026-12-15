/**
 * What a Route gives each member of a Party (`PTY-7`, `PTY-8`; ADR-0006,
 * point 4): the one measure the planner maximises for the least satisfied
 * member, and that the line and the tags of a Party option are told from.
 *
 * It is part of the definition of the Party objective, not optimisation
 * code, which is why it lives here and not in the planner: the planner, the
 * API that explains an option and every client compute it the same way. It
 * is integers only and under the `promenade/no-floating-point` lint rule.
 *
 * A member's satisfaction with a Route is the sum, over its Places, of what
 * the member's themes give each Place: a liked theme adds the Place's score
 * for it, a disliked one takes it away. A Break, popularity and the length of
 * a visit give nobody anything here: they are the same for every member, so
 * they never decide who gets least.
 */
import { SCORE_SCALE } from './planning-rules.ts';

/** A theme and a fixed-point number about it, as the problem states both. */
interface ThemeValue {
  readonly themeId: string;
  readonly value: number;
}

/** What the measure reads of a member: their theme weights. */
export interface SatisfactionMember {
  readonly memberId: string;
  readonly themeWeights: readonly ThemeValue[];
}

/** What the measure reads of a Place of the Route: its theme scores. */
export interface SatisfactionPlace {
  readonly themeScores: readonly ThemeValue[];
}

/**
 * A Place counts as one "for" a theme — "all of the architecture for Anya" —
 * when it scores at least half of the scale for it: a Place that only
 * touches a theme is not told to the member as theirs.
 */
export const THEME_STOP_SCORE = Math.trunc(SCORE_SCALE / 2);

/** What one theme of a member gives one Place: the weight times the score, at `SCORE_SCALE`. */
function themePart(weight: number, score: number): number {
  return Math.trunc((weight * score) / SCORE_SCALE);
}

/**
 * The satisfaction of a member with the Places of a Route, at `SCORE_SCALE`:
 * one liked theme fully met at one Place is `SCORE_SCALE`.
 */
export function memberSatisfaction(
  member: SatisfactionMember,
  places: readonly SatisfactionPlace[],
): number {
  const weights = new Map(member.themeWeights.map((theme) => [theme.themeId, theme.value]));
  let satisfaction = 0;
  for (const place of places) {
    for (const theme of place.themeScores) {
      satisfaction += themePart(weights.get(theme.themeId) ?? 0, theme.value);
    }
  }
  return satisfaction;
}

/**
 * True for a member who has a stake in what a Route holds: they like at
 * least one theme. A member who likes nothing is served by any Route that
 * keeps their Dealbreakers, so they are never the least satisfied one.
 */
export function hasStake(member: SatisfactionMember): boolean {
  return member.themeWeights.some((theme) => theme.value > 0);
}

/** A liked theme of a member, and how many Places of the Route are for it. */
export interface ThemeShare {
  readonly themeId: string;
  readonly stops: number;
}

/** What one option gives one member: the numbers its line and its tag are told from. */
export interface MemberShare {
  readonly memberId: string;
  /** See {@link memberSatisfaction}. */
  readonly satisfaction: number;
  /** The member's liked themes that Places of the Route are for, the most Places first. */
  readonly themes: readonly ThemeShare[];
  /** The member's liked themes that no Place of the Route is for, the most liked first. */
  readonly missing: readonly string[];
  /**
   * True for the member with a stake who gets least from the Route, where
   * the members with a stake do not all get the same; every member tied at
   * the least is. The line names them honestly (§4.8, edge cases).
   */
  readonly least: boolean;
}

/**
 * What a Route gives each member of the Party, in the order of the members.
 * `places` are the Places of the Route; a Break is none.
 */
export function partyShares(
  members: readonly SatisfactionMember[],
  places: readonly SatisfactionPlace[],
): MemberShare[] {
  const shares = members.map((member) => {
    const liked = member.themeWeights
      .filter((theme) => theme.value > 0)
      .sort((a, b) => b.value - a.value || compareIds(a.themeId, b.themeId));
    const themes: ThemeShare[] = [];
    const missing: string[] = [];
    for (const theme of liked) {
      let stops = 0;
      for (const place of places) {
        const score = place.themeScores.find((one) => one.themeId === theme.themeId)?.value ?? 0;
        if (score >= THEME_STOP_SCORE) stops += 1;
      }
      if (stops > 0) themes.push({ themeId: theme.themeId, stops });
      else missing.push(theme.themeId);
    }
    // A stable sort: themes with as many Places keep the order the member likes them in.
    themes.sort((a, b) => b.stops - a.stops);
    return {
      memberId: member.memberId,
      satisfaction: memberSatisfaction(member, places),
      themes,
      missing,
      stake: hasStake(member),
    };
  });

  let least = Number.MAX_SAFE_INTEGER;
  let most = Number.MIN_SAFE_INTEGER;
  let staked = 0;
  for (const share of shares) {
    if (!share.stake) continue;
    staked += 1;
    least = Math.min(least, share.satisfaction);
    most = Math.max(most, share.satisfaction);
  }
  const someGetLess = staked >= 2 && least < most;

  return shares.map(({ stake, ...share }) => ({
    ...share,
    least: someGetLess && stake && share.satisfaction === least,
  }));
}

/**
 * The Party objective of a Route (`PTY-7`; ADR-0006, point 4), as numbers
 * compared in turn, the greater better: the satisfactions of the members
 * with a stake from the least up, then the sum over every member.
 *
 * The least satisfied member decides first. Where two Routes give them the
 * same, the next least decides before the total: a member whom nothing a
 * Route may hold can serve — who only likes what another member's
 * Dealbreaker rules out — sits at the bottom of every Route, and the others
 * are still served as fairly as they can be rather than left to the sum.
 * Where no member has a stake, the sum alone decides.
 */
export function partyRanking(
  members: readonly SatisfactionMember[],
  places: readonly SatisfactionPlace[],
): number[] {
  let total = 0;
  const staked: number[] = [];
  for (const member of members) {
    const satisfaction = memberSatisfaction(member, places);
    total += satisfaction;
    if (hasStake(member)) staked.push(satisfaction);
  }
  staked.sort((a, b) => a - b);
  return [...staked, total];
}

/** True when the first ranking is better: the first number that differs is greater. */
export function isBetterRanking(a: readonly number[], b: readonly number[]): boolean {
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
}

/** Identifiers in the order of their code units, as everywhere in planning. */
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

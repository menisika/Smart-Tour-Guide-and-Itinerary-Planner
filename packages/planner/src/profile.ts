import type { PlanningProblem, RouteCharacter } from '@promenade/contracts';

import { FULL_LEAN_PERCENT, type OptionProfile, type PlannerConfig } from './config.ts';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/** The character of a profile turned round: classic and unusual change places. */
const TURNED: Readonly<Record<RouteCharacter, RouteCharacter>> = {
  classic: 'unusual',
  unusual: 'classic',
  relaxed: 'relaxed',
};

/**
 * The profile of the option with this number for a request (`RTE-7`,
 * `RTE-8`): the profiles of the configuration in their order, taken in turn
 * again by the numbers beyond the last. Where the configuration follows the
 * lean of the request and the request leans to the unusual, each profile is
 * turned round — its shift the other way, classic and unusual changing
 * places —, so that the first option leans the way the request does. The
 * same number of the same request always has the same profile.
 */
export function profileOf(
  config: PlannerConfig,
  optionNumber: number,
  request?: Pick<PlanningProblem, 'unusualPercent'>,
): OptionProfile {
  const { profiles } = config.options;
  const profile = profiles[optionNumber % profiles.length];
  if (profile === undefined) throw new Error('The configuration has no profile of an option.');

  const leansUnusual = request !== undefined && 2 * request.unusualPercent > FULL_LEAN_PERCENT;
  if (!config.options.followTheLean || !leansUnusual) return profile;
  return {
    ...profile,
    character: TURNED[profile.character],
    // Never the negative zero of a profile that shifts nothing.
    unusualShift: 0 - profile.unusualShift,
  };
}

/**
 * The problem as an option plans it: the request, but for the lean of the
 * profile, and — when `tight` — for the share of the time the profile takes.
 *
 * Less time is the usable time shortened, the buffer left as it is. A Route
 * that fits the shorter time fits the request, so the verifier, which is
 * given the request, accepts it.
 */
export function profiledProblem(
  problem: PlanningProblem,
  profile: OptionProfile,
  tight: boolean,
): PlanningProblem {
  const unusualPercent = Math.min(
    FULL_LEAN_PERCENT,
    Math.max(0, problem.unusualPercent + profile.unusualShift),
  );
  const usable = problem.timeBudgetSeconds - problem.bufferSeconds;
  const timeBudgetSeconds =
    tight && usable > 0
      ? problem.bufferSeconds + Math.ceil((usable * profile.timeSharePercent) / PERCENT)
      : problem.timeBudgetSeconds;

  return { ...problem, unusualPercent, timeBudgetSeconds };
}

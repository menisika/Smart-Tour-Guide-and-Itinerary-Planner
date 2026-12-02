import type { PlanningProblem } from '@promenade/contracts';

import { FULL_LEAN_PERCENT, type OptionProfile, type PlannerConfig } from './config.ts';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/**
 * The profile of the option with this number (`RTE-7`, `RTE-8`): the profiles
 * of the configuration in their order, taken in turn again by the numbers
 * beyond the last. The same number always has the same profile.
 */
export function profileOf(config: PlannerConfig, optionNumber: number): OptionProfile {
  const { profiles } = config.options;
  const profile = profiles[optionNumber % profiles.length];
  if (profile === undefined) throw new Error('The configuration has no profile of an option.');
  return profile;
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

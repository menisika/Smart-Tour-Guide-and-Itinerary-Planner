import {
  FIRST_OPTIONS,
  type PlannedRoute,
  type PlanningAnswer,
  type PlanningOptions,
  type PlanningProblem,
} from '@promenade/contracts';

import { type PlannerConfig, plannerConfigById } from './config.ts';
import { planOption } from './option.ts';
import { infeasibleAnswer, type InfeasibleAnswer } from './relax.ts';
import { requestHash } from './request-hash.ts';

/**
 * A problem names a planner configuration this build does not hold. Nothing
 * is planned with another one in its place: a Route is a function of the
 * numbers it was planned with (`NFR-2`), so the caller has to name a
 * configuration that exists.
 */
export class UnknownPlannerConfigError extends Error {
  readonly plannerConfigId: string;

  constructor(plannerConfigId: string) {
    super(`No planner configuration is called "${plannerConfigId}".`);
    this.name = 'UnknownPlannerConfigError';
    this.plannerConfigId = plannerConfigId;
  }
}

function configOf(problem: PlanningProblem): PlannerConfig {
  const config = plannerConfigById(problem.versions.plannerConfigId);
  if (config === undefined) throw new UnknownPlannerConfigError(problem.versions.plannerConfigId);
  return config;
}

/**
 * The options of a request from number 0 up to `last`, as far as they exist,
 * or the statement that nothing fits.
 *
 * An option is planned after all the options before it, because it has to
 * differ from each of them; so the options with the numbers below one that
 * does not exist are all there are, and no number beyond the limit of the
 * configuration is ever planned. Every option is seeded from the hash of the
 * request — which does not read the option number — and from its own number.
 */
function optionsUpTo(
  problem: PlanningProblem,
  config: PlannerConfig,
  last: number,
): InfeasibleAnswer | PlannedRoute[] {
  const seed = requestHash(problem);

  const first = planOption(problem, config, seed, 0, []);
  if (first === null) throw new Error('The first option of a request differs from none.');
  if (!first.found) return infeasibleAnswer(problem, config, first);

  const routes = [first.route];
  const free = [first.free];
  for (let number = 1; number <= last && number < config.options.limit; number += 1) {
    const next = planOption(problem, config, seed, number, free);
    if (next?.found !== true) break;
    routes.push(next.route);
    free.push(next.free);
  }
  return routes;
}

/**
 * Plans the option of a problem that its option number asks for (`RTE-3`,
 * `RTE-7`, `RTE-8`): the deterministic planner of ADR-0006, the same on the
 * server, on the phone and in the browser.
 *
 * The problem names its configuration; an identifier that names none is
 * refused with {@link UnknownPlannerConfigError}.
 *
 * The answer is one of three:
 *
 * - **a Route** — of many Places or of one (`RTE-11`). Option 0 is the
 *   request planned by the first profile of the configuration; each option
 *   after it is planned by its own profile and differs from every option
 *   before it (`planOption`). Each carries the character of its profile, and
 *   at every Place the features that say why it is there (`RTE-9`).
 * - **`no-further-option`** — Routes exist, and none differs enough from the
 *   options with lower numbers, or the number is beyond the most options a
 *   request has. "Another option" is the next number, as long as there is one.
 * - **`infeasible`** — the request has no Route at all, whatever the number:
 *   with the reason and with what to relax (`infeasibleAnswer`, `RTE-10`).
 *
 * The same problem always gives the same answer, however it lists its
 * candidates (`NFR-2`).
 */
export function planRoute(problem: PlanningProblem): PlanningAnswer {
  const config = configOf(problem);
  // A number beyond the limit has no Route; the first option still tells
  // whether the request has one at all, and nothing else is planned for it.
  const last = problem.optionNumber < config.options.limit ? problem.optionNumber : 0;
  const options = optionsUpTo(problem, config, last);
  if (!Array.isArray(options)) return options;

  const route = options[problem.optionNumber];
  return route === undefined ? { outcome: 'no-further-option' } : { outcome: 'route', route };
}

/**
 * What a request is first answered with (`RTE-7`): the options with the
 * numbers 0 to `FIRST_OPTIONS - 1` that exist, each exactly the Route
 * {@link planRoute} gives for its number, or the statement that nothing fits.
 *
 * The option number of the problem is not read. Planning the options here
 * takes each of them once; asking {@link planRoute} for each number in turn
 * would plan the first of them three times.
 */
export function planFirstOptions(problem: PlanningProblem): PlanningOptions {
  const options = optionsUpTo(problem, configOf(problem), FIRST_OPTIONS - 1);
  if (!Array.isArray(options)) return options;

  return { outcome: 'options', routes: options };
}

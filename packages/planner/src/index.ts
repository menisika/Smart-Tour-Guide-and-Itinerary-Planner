/**
 * The planner (ADR-0006): one deterministic heuristic that runs unchanged on
 * the server, on the phone and in the browser.
 *
 * Rules of this package, checked automatically:
 * - integer arithmetic only — no floating-point literal, no bare division, no
 *   `Math` function outside a short integer-safe list (`promenade/no-floating-point`);
 * - no clock, no randomness that is not seeded, explicit tie-breaking.
 *
 * `planRoute` plans one Route in four steps: it looks up the versioned
 * configuration the problem names, reduces the candidates by the fixed rule of
 * the preselection (ADR-0006, point 12), scores what is left for the request,
 * and builds the Route by a seeded iterated local search with a budget counted
 * in iterations (ADR-0006, points 1–3).
 */
export {
  bufferSecondsOf,
  currentPlannerConfig,
  type PlannerConfig,
  plannerConfigById,
  plannerConfigFaults,
  plannerConfigs,
} from './config.ts';
export { type Exclusion, exclusionRule } from './exclude.ts';
export { planRoute, UnknownPlannerConfigError } from './plan-route.ts';
export {
  type BlockedPin,
  type LeftOut,
  preselectCandidates,
  type PreselectedBreak,
  type PreselectedPlace,
  type Preselection,
} from './preselect.ts';
export { fitRule, type Misfit } from './reach.ts';
export { type PlaceScore, placeScorer, popularityLevels, themeContributions } from './score.ts';

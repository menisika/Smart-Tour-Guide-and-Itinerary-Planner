/**
 * The planner (ADR-0006): one deterministic heuristic that runs unchanged on
 * the server, on the phone and in the browser.
 *
 * Rules of this package, checked automatically:
 * - integer arithmetic only — no floating-point literal, no bare division, no
 *   `Math` function outside a short integer-safe list (`promenade/no-floating-point`);
 * - no clock, no randomness that is not seeded, explicit tie-breaking.
 *
 * What comes before the search is real: the versioned configuration, the
 * scores of the Places for a request, and the fixed rule that reduces any
 * number of candidates to what the search works on (ADR-0006, point 12).
 *
 * PLACEHOLDER: `planRoute` is a stub, not the iterated local search, and does
 * not use the preselection yet. It is written against the real description of
 * a planning problem in `contracts`, so the suites and the pipeline around it
 * are already the real ones.
 */
export {
  currentPlannerConfig,
  type PlannerConfig,
  plannerConfigById,
  plannerConfigFaults,
  plannerConfigs,
} from './config.ts';
export { type Exclusion, exclusionRule } from './exclude.ts';
export { planRoute } from './plan-route.ts';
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

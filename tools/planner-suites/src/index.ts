/**
 * The suites that gate every change of the planner (ADR-0006, point 9;
 * ADR-0027, points 1 and 2; `NFR-1`, `NFR-2`, `NFR-38`):
 *
 * - **acceptance** — over a generated set of more than a thousand problems,
 *   every option shown is accepted by the verifier, and "nothing fits" is
 *   never said of a request that has a Route of one Place;
 * - **reproducibility** — ten repetitions give the same bytes, and so does
 *   every order of the candidates;
 * - **broken planners** — each has one defect, and the verifier must catch it;
 * - **properties of an outing** — no first stop at the door, no claim of fame
 *   for a Place no Source knows, options that leave each other Places and
 *   are no stub of the first, a Break the Party would like that never
 *   refuses a request (S1.1-11). They run over the generated set and over
 *   outings drawn on their own;
 * - **the Party** — over generated Parties no offered Route breaks any
 *   member's Dealbreaker, and the member who likes only what another rules
 *   out is named as the one who gets least (S1.11-01; §4.8, acceptance).
 *
 * The suites reach the planner through `planRoute` alone and read nothing but
 * its answers. They run in `pnpm test`. The generated set is also what the
 * corpus of `tools/engine-parity` takes its problems from.
 */
export {
  ACCEPTANCE_CASES,
  ACCEPTANCE_SEED,
  type AcceptanceFailure,
  type AcceptanceOptions,
  type AcceptanceRun,
  type CaseResult,
  checkCase,
  describeFailure,
  type Finding,
  type FindingKind,
  findingKinds,
  OPTIONS_ASKED,
  type Planner,
  runAcceptance,
} from './acceptance.ts';
export {
  type BrokenPlanner,
  brokenPlanners,
  type Catch,
  firstCatch,
  namesTheDefect,
} from './broken-planners.ts';
export { type Coverage, emptyCoverage, tally } from './coverage.ts';
export {
  describeDifference,
  type Difference,
  orderDifference,
  reordered,
  REPETITIONS,
  repetitionDifference,
  reproducibilityCases,
  type UnsteadyPlanner,
  unsteadyPlanners,
} from './reproducibility.ts';
export {
  checkParty,
  CONFLICT_MEMBER,
  conflictTownArbitrary,
  PARTY_SEED,
  type PartyFinding,
  type PartyFindingKind,
  partyFindingKinds,
  type PartyResult,
  partyTownArbitrary,
  sampleConflicts,
  sampleParties,
} from './party.ts';
export {
  addCounts,
  type Breach,
  type BreachKind,
  breachKinds,
  checkOuting,
  longestCategoryRun,
  noCounts,
  type PropertyCounts,
  type PropertyResult,
} from './properties.ts';
export {
  type Expectation,
  mixedScenarios,
  sampleCases,
  type Scenario,
  scenarioArbitraries,
  scenarios,
  type SuiteCase,
  suiteCaseArbitrary,
} from './scenarios.ts';
export {
  TIMING_FIXTURE_CANDIDATES,
  TIMING_FIXTURE_FILE,
  TIMING_FIXTURE_SEED,
  timingFixtureProblem,
} from './timing-fixture.ts';
export { problemOf, townArbitrary, type TownKnobs, type TownSpec } from './town.ts';
export { fitsAlone, placesThatFitAlone, routesThrough } from './witness.ts';

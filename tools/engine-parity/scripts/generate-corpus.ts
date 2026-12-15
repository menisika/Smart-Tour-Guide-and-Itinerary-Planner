/**
 * Writes the corpus of planning requests. It was generated once, from the
 * seeds below, and is committed: the pipeline never generates it, so a new
 * version of the generator cannot change what the engines are compared on.
 *
 *     node --conditions=@promenade/source tools/engine-parity/scripts/generate-corpus.ts
 *
 * Extend the corpus by adding entries here and running the script again; the
 * existing entries keep their bytes as long as their seeds and the generator
 * stay as they are. Then run the check with `--update-hashes`.
 */
import { writeFileSync } from 'node:fs';

import {
  type Dealbreaker,
  dealbreakerFlags,
  dealbreakers,
  FIRST_OPTIONS,
  type PlaceCandidate,
  type PlanningProblem,
  planningProblemSchema,
} from '@promenade/contracts';
import { samplePlanningProblems } from '@promenade/contracts/testing';
import { currentPlannerConfig } from '@promenade/planner/config';
import {
  problemOf,
  sampleCases,
  sampleConflicts,
  sampleParties,
  type Scenario,
  townArbitrary,
} from '@promenade/planner-suites';
import fc from 'fast-check';

import type { CorpusEntry } from '../src/answer.ts';
import { canonicalJson } from '../src/canonical-json.ts';
import { corpusFile } from '../src/engines.ts';

const SOLO_SEED = 20261126;
const PARTY_SEED = 20261127;

/**
 * The configuration the corpus was first written with. Every request of
 * S1.1-05 and S1.1-07 names it, whatever the current one is, so that its
 * bytes stay as they were; the requests of a later version are added after
 * them (S1.1-11).
 */
const FIRST_VERSION = 'planner-1';

/** The same problem, planned with the configuration of this identifier. */
const plannedWith = (problem: PlanningProblem, plannerConfigId: string): PlanningProblem => ({
  ...problem,
  versions: { ...problem.versions, plannerConfigId },
});

/**
 * The generator of `contracts` names a configuration nobody has: it cannot
 * know the planner's. A request of the corpus names the one that was current
 * when it was written, as the API does for a request it receives.
 */
const numbered = (
  prefix: string,
  problems: readonly PlanningProblem[],
  plannerConfigId = FIRST_VERSION,
): CorpusEntry[] =>
  problems.map((problem, index) => ({
    id: `${prefix}-${String(index + 1).padStart(4, '0')}`,
    problem: plannedWith(problem, plannerConfigId),
  }));

// One person, as in S1, with enough candidates for an ordering to matter.
const solo = numbered(
  'solo',
  samplePlanningProblems(SOLO_SEED, 120, { maxMembers: 1, maxCandidates: 16 }),
);

// Party-shaped requests: several members with their own Dealbreakers and pace.
const party = numbered(
  'party',
  samplePlanningProblems(PARTY_SEED, 200, { maxMembers: 5, maxCandidates: 16 })
    .filter((problem) => problem.party.members.length > 1)
    .slice(0, 40),
);

// Edge cases, cut from the first solo request that has several candidates.
const base = solo.find((entry) => entry.problem.candidates.length >= 4)?.problem;
if (base === undefined) throw new Error('No solo request has four candidates.');

const noPathToFinish = base.travel.seconds.map((row, from) =>
  row.map((seconds, to) => ((from === 1) !== (to === 1) ? null : seconds)),
);

const edges: CorpusEntry[] = [
  { id: 'edge-zero-budget', problem: { ...base, timeBudgetSeconds: 0 } },
  { id: 'edge-buffer-larger-than-budget', problem: { ...base, bufferSeconds: 36_000 } },
  {
    id: 'edge-no-candidates',
    problem: {
      ...base,
      candidates: [],
      pinnedPlaceIds: [],
      travel: {
        ...base.travel,
        seconds: base.travel.seconds.slice(0, 2).map((row) => row.slice(0, 2)),
      },
    },
  },
  {
    id: 'edge-no-path-to-finish',
    problem: { ...base, travel: { ...base.travel, seconds: noPathToFinish } },
  },
  {
    id: 'edge-every-place-closed',
    problem: {
      ...base,
      pinnedPlaceIds: [],
      candidates: base.candidates.map((candidate) =>
        candidate.type === 'place'
          ? { ...candidate, hours: { confidence: 'known' as const, intervals: [] } }
          : candidate,
      ),
    },
  },
  { id: 'edge-break-required', problem: { ...base, break: { required: true } } },
];

// ── Every constraint (S1.1-05) ──────────────────────────────────────────────
//
// The requests above come from the generator of `contracts`: a dozen
// candidates at most, Routes of a stop or two. The ones below are towns of
// the suites that gate the planner (`tools/planner-suites`), each scenario
// bent to make one constraint bind, so that both engines compute what a Route
// is checked for: the time budget and the buffer, opening hours and the wait
// for them, hours shared with a Territory, visits at the pace of the Party,
// Dealbreakers, pinned Places, Breaks asked for and unasked, unknown hours,
// closures, pairs with no path — and each way of nothing fitting, with what
// to relax.

const SCENARIO_SEED = 20261202;

/** How many requests of each scenario the corpus holds. */
const perScenario: readonly (readonly [Scenario, number])[] = [
  ['town', 36],
  ['pins', 16],
  ['breaks', 16],
  ['unknown-hours', 12],
  ['territories', 16],
  ['dealbreakers', 16],
  ['single-place', 8],
  ['tight', 12],
  ['no-path', 4],
  ['budget-below-travel', 6],
  ['all-closed', 6],
  ['pinned-do-not-fit', 12],
  ['nothing-fits', 6],
];

// Mostly the first option is asked for, and now and then the second or the
// third: a number drawn at random would mostly name an option that is not
// there, and the answer to that says little about the search.
const OPTION_IN_TURN = [0, 0, 1, 0, 0, 2];
const constraints = perScenario.flatMap(([scenario, count]) =>
  numbered(
    scenario,
    sampleCases(SCENARIO_SEED, count, scenario).map((suiteCase, index) => ({
      ...suiteCase.problem,
      optionNumber: OPTION_IN_TURN[index % OPTION_IN_TURN.length] ?? 0,
    })),
  ),
);

/**
 * The same towns for the same seed, with nothing that stands against a Route
 * by itself: no pinned Place, no Break asked for.
 */
const towns = (
  seed: number,
  count: number,
  places: { min: number; max: number },
  budgetSeconds: { min: number; max: number },
) =>
  fc
    .sample(townArbitrary({ places, budgetSeconds }), { seed, numRuns: count })
    .map((town) => problemOf({ ...town, pinned: [], breakRequired: false }));

const HOUR = 3600;

// Options (`RTE-7`, `RTE-8`): two towns with more Places than one Route
// holds, each asked for every number from the first to past the ones a
// request is first answered with, and for two numbers no request has.
const OPTION_NUMBERS = [0, 1, 2, 3, 4, 5, 12, 40];
const options: CorpusEntry[] = towns(
  20261203,
  2,
  { min: 36, max: 48 },
  { min: 2 * HOUR, max: 3 * HOUR },
).flatMap((problem, town) =>
  OPTION_NUMBERS.map((optionNumber) => ({
    id: `options-${String(town + 1)}-number-${String(optionNumber).padStart(2, '0')}`,
    problem: { ...problem, optionNumber },
  })),
);

// More Places than the search works on: the preselection orders them all and
// keeps the best under the ceiling per kind (ADR-0006, point 12). Ordering a
// long list is where two engines part first.
const large = numbered(
  'large',
  towns(20261204, 2, { min: 160, max: 180 }, { min: 3 * HOUR, max: 5 * HOUR }).map(
    (problem, index) => ({ ...problem, optionNumber: index }),
  ),
);

// Ways out (`RTE-10`): requests in which one thing alone stands against the
// only Place that fits, so that the answer names that thing. They are cut
// from towns whose budget holds one Place; a Party of one, because a
// Dealbreaker is offered to nobody but its owner.
const alone = sampleCases(20261205, 60, 'single-place')
  .map((suiteCase) => suiteCase.problem)
  .filter((problem) => problem.party.members.length === 1);

const everyPlace = (
  problem: PlanningProblem,
  change: (place: PlaceCandidate) => PlaceCandidate,
  dealbreakersOfTheMember: readonly Dealbreaker[] = [],
): PlanningProblem => ({
  ...problem,
  optionNumber: 0,
  party: {
    members: problem.party.members.map((member) => ({
      ...member,
      dealbreakers: dealbreakersOfTheMember,
    })),
  },
  candidates: problem.candidates.map((candidate) =>
    candidate.type === 'place' ? change(candidate) : candidate,
  ),
  // A member who rules out stairs gets the times of paths without them.
  travel: { ...problem.travel, avoidsStairs: true },
});

const inside = (place: PlaceCandidate): PlaceCandidate => ({
  ...place,
  experience: 'inside',
  flags: { ...place.flags, inside: true },
});

const waysOut: CorpusEntry[] = [
  ...alone.slice(0, 2).map((problem, index) => ({
    id: `way-out-allow-inside-${String(index + 1)}`,
    problem: { ...everyPlace(problem, inside), allowInside: false },
  })),
  ...alone.slice(2, 4).map((problem, index) => ({
    id: `way-out-include-unknown-hours-${String(index + 1)}`,
    problem: {
      ...everyPlace(problem, (place) => ({ ...inside(place), hours: { confidence: 'unknown' } })),
      allowInside: true,
      excludeUnknownHours: true,
    },
  })),
  ...dealbreakers.map((dealbreaker, index) => ({
    id: `way-out-dealbreaker-${dealbreaker}`,
    problem: {
      ...everyPlace(
        alone[4 + index] ?? base,
        (place) =>
          dealbreaker === 'no-inside'
            ? inside(place)
            : { ...place, flags: { ...place.flags, [dealbreakerFlags[dealbreaker]]: true } },
        [dealbreaker],
      ),
      allowInside: true,
    },
  })),
];

// The requests above were written with the first configuration, and keep it.
const firstEntries = [
  ...solo,
  ...party,
  ...edges,
  ...constraints,
  ...options,
  ...large,
  ...waysOut,
].map((entry) => ({ ...entry, problem: plannedWith(entry.problem, FIRST_VERSION) }));

// ── The objective of an outing (S1.1-11) ────────────────────────────────────
//
// The requests below are planned with the configuration that is current:
// worth by the visit and inside, monotony as a cost over the category of a
// Place, the popularity of the Places a Source knows, the first option
// capped and no stub of it, no first stop at the door, a Break the Party
// would like. Outings of the suites, with their categories and the Places no
// Source knows; towns of the scenarios that bind the S1.1-05 constraints, on
// the new numbers; and a town asked for every option.

const OUTING_SEED = 20261204;
/**
 * The configuration these requests were written with, the current one then;
 * they keep it, whatever is current now, so that their bytes stay as they
 * were (S1.11-01).
 */
const current = 'planner-2';

const outings = numbered(
  'outing',
  sampleCases(OUTING_SEED, 40, 'outing').map((suiteCase, index) => ({
    ...suiteCase.problem,
    optionNumber: OPTION_IN_TURN[index % OPTION_IN_TURN.length] ?? 0,
  })),
  current,
);

const constraintsNow = (
  [
    ['town', 12],
    ['pins', 6],
    ['breaks', 6],
    ['territories', 6],
    ['dealbreakers', 6],
    ['tight', 4],
    ['nothing-fits', 4],
  ] as const
).flatMap(([scenario, count]) =>
  numbered(
    `now-${scenario}`,
    sampleCases(OUTING_SEED, count, scenario).map((suiteCase) => suiteCase.problem),
    current,
  ),
);

const optionsNow: CorpusEntry[] = towns(
  OUTING_SEED,
  1,
  { min: 36, max: 48 },
  { min: 2 * HOUR, max: 3 * HOUR },
).flatMap((problem) =>
  OPTION_NUMBERS.map((optionNumber) => ({
    id: `now-options-number-${String(optionNumber).padStart(2, '0')}`,
    problem: plannedWith({ ...problem, optionNumber }, current),
  })),
);

// ── The Party (S1.11-01; `PTY-7`) ───────────────────────────────────────────
//
// Parties of two to five members, each with their own Dealbreakers, planned
// with the configuration that plans a Party in rounds and keeps the least
// satisfied member first; and the conflict of §4.8, in which one member likes
// only what another rules out. They are asked for the first three options,
// so that both engines also compute the lean of the options after the first.

const PARTY_OBJECTIVE_SEED = 20261214;
const partyNow = currentPlannerConfig.id;

const parties = numbered(
  'party-objective',
  sampleParties(PARTY_OBJECTIVE_SEED, 24).map((problem, index) => ({
    ...problem,
    optionNumber: index % FIRST_OPTIONS,
  })),
  partyNow,
);
const conflicts = numbered(
  'party-conflict',
  sampleConflicts(PARTY_OBJECTIVE_SEED, 12).map((problem, index) => ({
    ...problem,
    optionNumber: index % FIRST_OPTIONS,
  })),
  partyNow,
);

const entries = [
  ...firstEntries,
  ...outings,
  ...constraintsNow,
  ...optionsNow,
  ...parties,
  ...conflicts,
];
for (const entry of entries) planningProblemSchema.parse(entry.problem);

writeFileSync(corpusFile, entries.map((entry) => `${canonicalJson(entry)}\n`).join(''));
console.log(`Wrote ${entries.length} requests to ${corpusFile}.`);

/**
 * The acceptance suite (ADR-0006, point 9; ADR-0027, point 1; `NFR-1`): over
 * the generated set, every option a planner shows is accepted by the
 * verifier, and what it answers instead of a Route is true as far as the
 * contract and the verifier can tell.
 *
 * A planner is anything with the signature of `planRoute`. The suite reads
 * its answers and nothing else of it, so the same suite runs the real planner
 * and the deliberately broken ones of `broken-planners.ts`.
 */
import {
  FINISH_NODE,
  FIRST_OPTIONS,
  latestFinishAt,
  partyPacePercent,
  type PlannedRoute,
  type PlanningAnswer,
  planningAnswerSchema,
  type PlanningProblem,
  type Relaxation,
  type RouteViolation,
  secondsAtPace,
  START_NODE,
  stopCandidateId,
} from '@promenade/contracts';
import { verifyRoute } from '@promenade/verifier';
import fc from 'fast-check';

import { type Coverage, emptyCoverage, tally } from './coverage.ts';
import { suiteCaseArbitrary, type SuiteCase } from './scenarios.ts';
import { placesThatFitAlone } from './witness.ts';

/** Anything that answers a planning problem as `planRoute` does. */
export type Planner = (problem: PlanningProblem) => PlanningAnswer;

/**
 * The options the suite asks of every request: the ones it is first answered
 * with (`RTE-7`), and "another option" twice (`RTE-8`).
 */
export const OPTIONS_ASKED = FIRST_OPTIONS + 2;

/** The seed of the generated set. The set is the same on every run and every machine. */
export const ACCEPTANCE_SEED = 20_261_202;
/** How many problems the set holds; `NFR-1` asks for 1 000 at least. */
export const ACCEPTANCE_CASES = 1200;

/**
 * What the suite can find wrong with the answers to one request:
 *
 * - `threw` — the planner threw instead of answering;
 * - `not-the-contract` — the answer is not one the schema of the contract accepts;
 * - `rejected` — the verifier rejects the Route (`RTE-6`, `NFR-1`);
 * - `not-the-option-asked` — the Route carries another option number, or is not the planner's;
 * - `no-first-option` — the first option answers "no further option", which only a later one may;
 * - `infeasible-for-one-option` — nothing fits for one option and something does for another:
 *   whether anything fits is a fact of the request;
 * - `option-after-the-last` — a Route follows a number that had none;
 * - `same-route-twice` — two options hold the same stops in the same order (`RTE-7`);
 * - `reason-not-true` — the reason given for "nothing fits" contradicts the problem;
 * - `relaxation-of-nothing` — a way out lifts something the request does not hold,
 *   or the first one of a budget below the walk is not the time to add (`RTE-10`);
 * - `a-place-fits` — "nothing fits", and a Route of one Place is accepted by the verifier (`RTE-11`);
 * - `not-what-the-problem-makes-true` — the scenario built the problem so that the
 *   answer is known, and it is another.
 */
export const findingKinds = [
  'threw',
  'not-the-contract',
  'rejected',
  'not-the-option-asked',
  'no-first-option',
  'infeasible-for-one-option',
  'option-after-the-last',
  'same-route-twice',
  'reason-not-true',
  'relaxation-of-nothing',
  'a-place-fits',
  'not-what-the-problem-makes-true',
] as const;
export type FindingKind = (typeof findingKinds)[number];

export interface Finding {
  readonly kind: FindingKind;
  /** The option the finding is about; `null` when it is about the request. */
  readonly optionNumber: number | null;
  readonly detail: string;
  /** What the verifier listed, for the kind `rejected`; empty otherwise. */
  readonly violations: readonly RouteViolation[];
}

/** The answers of a planner to one request, and what the suite found in them. */
export interface CaseResult {
  /** The answer to each option asked, by its number; `null` where there is none to read. */
  readonly answers: readonly (PlanningAnswer | null)[];
  readonly findings: readonly Finding[];
}

function describeViolation(violation: RouteViolation): string {
  const parts: string[] = [violation.code];
  if (violation.stopIndex !== null) parts.push(`at stop ${violation.stopIndex}`);
  if (violation.candidateId !== null) parts.push(`(${violation.candidateId})`);
  if (violation.dealbreaker !== null) parts.push(`of ${violation.dealbreaker}`);
  if (violation.seconds !== null) parts.push(`by ${violation.seconds} s`);
  return parts.join(' ');
}

/** The stops of a Route as one string: what two options may not share. */
function stopsOf(route: PlannedRoute): string {
  return route.stops.map((stop) => `${stop.type}:${stopCandidateId(stop)}`).join(' → ');
}

/** True when the request holds what the relaxation lifts, so that lifting it changes something. */
function relaxesSomething(problem: PlanningProblem, relaxation: Relaxation): boolean {
  switch (relaxation.relax) {
    case 'time-budget':
      return relaxation.addSeconds > 0;
    case 'start-time':
      return relaxation.shiftSeconds !== 0;
    case 'allow-inside':
      return !problem.allowInside;
    case 'include-unknown-hours':
      return problem.excludeUnknownHours;
    case 'dealbreaker':
      return problem.party.members.some((member) =>
        member.dealbreakers.includes(relaxation.dealbreaker),
      );
    case 'pinned-place':
      return problem.pinnedPlaceIds.includes(relaxation.placeId);
    case 'break':
      return problem.break.required;
  }
}

/**
 * By how many seconds the walk from the start to the finish alone misses the
 * time before the buffer; zero when it fits, `null` when there is no path.
 */
function walkShortfall(problem: PlanningProblem): number | null {
  const direct = problem.travel.seconds[START_NODE]?.[FINISH_NODE] ?? null;
  if (direct === null) return null;
  const walkEndsAt = problem.startAt + secondsAtPace(direct, partyPacePercent(problem.party));
  return Math.max(0, walkEndsAt - latestFinishAt(problem));
}

/** What an answer of "nothing fits" says that the problem, or the verifier, contradicts. */
function infeasibleFindings(
  problem: PlanningProblem,
  answer: Extract<PlanningAnswer, { outcome: 'infeasible' }>,
): Finding[] {
  const findings: Finding[] = [];
  const say = (kind: FindingKind, detail: string): void => {
    findings.push({ kind, optionNumber: null, detail, violations: [] });
  };
  const shortfall = walkShortfall(problem);

  if (answer.reason === 'no-path' && shortfall !== null) {
    say('reason-not-true', 'The reason is "no-path", and the start has a path to the finish.');
  }
  if (answer.reason === 'budget-below-travel') {
    if (shortfall === null || shortfall === 0) {
      say(
        'reason-not-true',
        'The reason is "budget-below-travel", and the walk from the start to the finish fits the time.',
      );
    } else {
      const first = answer.relaxations[0];
      if (first?.relax !== 'time-budget' || first.addSeconds < shortfall) {
        say(
          'relaxation-of-nothing',
          `The walk alone misses the time by ${shortfall} s; the first way out has to add at least that, and it is ${JSON.stringify(first ?? null)}.`,
        );
      }
    }
  }
  if (
    answer.reason === 'all-closed' &&
    !problem.candidates.some((candidate) => candidate.type === 'place')
  ) {
    say(
      'reason-not-true',
      'The reason is "all-closed", and the problem has no Place to be closed.',
    );
  }
  if (answer.reason === 'pinned-do-not-fit' && problem.pinnedPlaceIds.length === 0) {
    say('reason-not-true', 'The reason is "pinned-do-not-fit", and the request pins no Place.');
  }

  for (const relaxation of answer.relaxations) {
    if (!relaxesSomething(problem, relaxation)) {
      say(
        'relaxation-of-nothing',
        `The way out ${JSON.stringify(relaxation)} lifts nothing the request holds.`,
      );
    }
  }

  const fitting = placesThatFitAlone(problem);
  if (fitting.length > 0) {
    say(
      'a-place-fits',
      `Nothing fits, says the planner; the verifier accepts the Route of one Place through ${fitting.slice(0, 3).join(', ')}.`,
    );
  }
  return findings;
}

/** Where the answers differ from what the scenario built the problem to give. */
function expectationFindings(suiteCase: SuiteCase, answers: CaseResult['answers']): Finding[] {
  const { expected } = suiteCase;
  const first = answers[0] ?? null;
  if (expected === null || first === null) return [];

  const findings: Finding[] = [];
  const say = (optionNumber: number, detail: string): void => {
    findings.push({
      kind: 'not-what-the-problem-makes-true',
      optionNumber,
      detail,
      violations: [],
    });
  };

  if (expected.outcome === 'infeasible') {
    if (first.outcome !== 'infeasible' || first.reason !== expected.reason) {
      say(
        0,
        `The problem was built so that nothing fits, for the reason "${expected.reason}"; the answer is ${first.outcome === 'infeasible' ? `the reason "${first.reason}"` : `"${first.outcome}"`}.`,
      );
    }
    return findings;
  }

  if (first.outcome !== 'route') {
    say(0, `The problem was built so that a Route exists; the answer is "${first.outcome}".`);
  }
  if (expected.placeStops !== null) {
    answers.forEach((answer, optionNumber) => {
      if (answer?.outcome !== 'route') return;
      const held = answer.route.stops.filter((stop) => stop.type === 'place').length;
      if (held !== expected.placeStops) {
        say(
          optionNumber,
          `The problem was built so that a Route holds ${expected.placeStops} Place(s); this one holds ${held}.`,
        );
      }
    });
  }
  return findings;
}

/**
 * Asks the planner for every option of one request and lists what is wrong
 * with the answers; an empty list is a request the suite accepts.
 */
export function checkCase(plan: Planner, suiteCase: SuiteCase): CaseResult {
  const findings: Finding[] = [];
  const answers: (PlanningAnswer | null)[] = [];

  for (let optionNumber = 0; optionNumber < OPTIONS_ASKED; optionNumber += 1) {
    const problem = { ...suiteCase.problem, optionNumber };
    const say = (kind: FindingKind, detail: string, violations: readonly RouteViolation[] = []) => {
      findings.push({ kind, optionNumber, detail, violations });
    };

    let answer: PlanningAnswer;
    try {
      answer = plan(problem);
    } catch (error) {
      say('threw', error instanceof Error ? `${error.name}: ${error.message}` : String(error));
      answers.push(null);
      continue;
    }

    const parsed = planningAnswerSchema.safeParse(answer);
    if (!parsed.success) {
      say('not-the-contract', parsed.error.message);
      answers.push(null);
      continue;
    }
    answers.push(answer);
    if (answer.outcome !== 'route') continue;

    const { route } = answer;
    if (route.optionNumber !== optionNumber || route.origin !== 'planner') {
      say(
        'not-the-option-asked',
        `The Route says option ${route.optionNumber}, origin "${route.origin}".`,
      );
    }
    const violations = verifyRoute(problem, route);
    if (violations.length > 0) {
      say(
        'rejected',
        `The verifier rejects the Route: ${violations.map(describeViolation).join('; ')}.`,
        violations,
      );
    }
  }

  const first = answers[0] ?? null;
  if (first?.outcome === 'no-further-option') {
    findings.push({
      kind: 'no-first-option',
      optionNumber: 0,
      detail: 'The first option has no lower number to repeat.',
      violations: [],
    });
  }

  let lastOption: number | null = null;
  const seen = new Map<string, number>();
  answers.forEach((answer, optionNumber) => {
    if (answer === null || first === null) return;
    const say = (kind: FindingKind, detail: string): void => {
      findings.push({ kind, optionNumber, detail, violations: [] });
    };

    const sameAsFirst = JSON.stringify(answer) === JSON.stringify(first);
    if ((answer.outcome === 'infeasible' || first.outcome === 'infeasible') && !sameAsFirst) {
      say(
        'infeasible-for-one-option',
        `Option 0 answers "${first.outcome}" and this one "${answer.outcome}"${answer.outcome === first.outcome ? ', with another reason or other ways out' : ''}.`,
      );
    }
    if (answer.outcome === 'no-further-option') lastOption ??= optionNumber;
    if (answer.outcome !== 'route') return;

    if (lastOption !== null) {
      say('option-after-the-last', `Option ${lastOption} did not exist, and this one does.`);
    }
    const stops = stopsOf(answer.route);
    const twin = seen.get(stops);
    if (twin !== undefined) {
      say('same-route-twice', `The stops are those of option ${twin}: ${stops || '(none)'}.`);
    } else {
      seen.set(stops, optionNumber);
    }
  });

  if (first?.outcome === 'infeasible') {
    findings.push(...infeasibleFindings({ ...suiteCase.problem, optionNumber: 0 }, first));
  }
  findings.push(...expectationFindings(suiteCase, answers));

  return { answers, findings };
}

export interface AcceptanceOptions {
  readonly seed?: number;
  readonly cases?: number;
  /**
   * Whether a failing problem is reduced to the smallest one that still
   * fails. It takes many more runs of the planner, so a test that only needs
   * to know that the suite fails switches it off.
   */
  readonly shrink?: boolean;
}

/** The first request a planner failed on. */
export interface AcceptanceFailure {
  /** The failing problem; the smallest one found when the run shrinks. */
  readonly suiteCase: SuiteCase;
  readonly findings: readonly Finding[];
  /** How many problems had been checked when the first one failed. */
  readonly failedAfter: number;
  readonly shrinks: number;
}

export interface AcceptanceRun {
  readonly passed: boolean;
  readonly seed: number;
  /** How many problems the run was to check. */
  readonly cases: number;
  /** What the problems and the answers covered; of the whole set only when the run passed. */
  readonly coverage: Coverage;
  readonly failure: AcceptanceFailure | null;
}

/**
 * Runs the acceptance suite on a planner: every problem of the generated set,
 * every option. It stops at the first request with a finding and — unless
 * told not to — reduces the problem to the smallest that still fails.
 */
export function runAcceptance(plan: Planner, options: AcceptanceOptions = {}): AcceptanceRun {
  const seed = options.seed ?? ACCEPTANCE_SEED;
  const cases = options.cases ?? ACCEPTANCE_CASES;
  const coverage = emptyCoverage();

  // The last request that failed is the one a run that reduces ends on: every
  // smaller problem it tries after that one passes. It is kept as it was
  // found, because a planner that keeps something between calls would not
  // answer the same way if it were asked again.
  const last: { failed: Pick<AcceptanceFailure, 'suiteCase' | 'findings'> | null } = {
    failed: null,
  };

  const details = fc.check(
    fc.property(suiteCaseArbitrary, (suiteCase) => {
      const { answers, findings } = checkCase(plan, suiteCase);
      tally(coverage, suiteCase, answers);
      if (findings.length > 0) last.failed = { suiteCase, findings };
      return findings.length === 0;
    }),
    { seed, numRuns: cases, endOnFailure: options.shrink === false },
  );

  return {
    passed: !details.failed,
    seed,
    cases,
    coverage,
    failure:
      details.failed && last.failed !== null
        ? { ...last.failed, failedAfter: details.numRuns, shrinks: details.numShrinks }
        : null,
  };
}

/**
 * What a failed run prints: where it failed, each finding, and the failing
 * problem as a constant to paste into a test.
 */
export function describeFailure(run: AcceptanceRun): string {
  if (run.failure === null) return 'The acceptance suite passed.';
  const { suiteCase, findings, failedAfter, shrinks } = run.failure;

  return [
    `The acceptance suite failed on a problem of the scenario "${suiteCase.scenario}" (seed ${run.seed}, problem ${failedAfter} of ${run.cases}, reduced ${shrinks} times).`,
    '',
    ...findings.map(
      (finding) =>
        `  ${finding.optionNumber === null ? 'the request' : `option ${finding.optionNumber}`} · ${finding.kind} · ${finding.detail}`,
    ),
    '',
    ...(suiteCase.expected === null
      ? []
      : [`The scenario makes true: ${JSON.stringify(suiteCase.expected)}`, '']),
    'The problem, ready to paste as a fixture:',
    '',
    `const problem: PlanningProblem = ${JSON.stringify(suiteCase.problem, null, 2)};`,
  ].join('\n');
}

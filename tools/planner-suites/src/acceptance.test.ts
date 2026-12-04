import {
  type InfeasibleReason,
  infeasibleReasons,
  latestFinishAt,
  partyPacePercent,
  type PlanningAnswer,
  secondsAtPace,
} from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  type AcceptanceRun,
  checkCase,
  describeFailure,
  type FindingKind,
  findingKinds,
  type Planner,
  runAcceptance,
} from './acceptance.ts';
import type { Coverage } from './coverage.ts';
import { mixedScenarios, sampleCases, type Scenario, type SuiteCase } from './scenarios.ts';

/**
 * The first gate of ADR-0027 (`NFR-1`, `NFR-38`): the real planner, every
 * problem of the generated set, every option. `pnpm test` runs it on every
 * change, and one Route the verifier rejects fails it.
 *
 * A failing run reduces the problem to the smallest that still fails before
 * it reports, which is why the run is given minutes and not seconds.
 */
const RUN_TIMEOUT = 600_000;

describe('the acceptance suite, on the planner', () => {
  let run: AcceptanceRun;

  beforeAll(() => {
    run = runAcceptance(planRoute);
  }, RUN_TIMEOUT);

  it('finds every option of at least 1 000 generated problems accepted by the verifier', () => {
    expect(run.passed, describeFailure(run)).toBe(true);
    expect(run.coverage.cases).toBeGreaterThanOrEqual(1000);
  });

  /**
   * What the Routes of the run have to hold for "every Route was accepted" to
   * mean something. Each floor is a fraction of what the planner gives today:
   * low enough to stand when the planner changes its mind about a Route, high
   * enough to fail when a constraint has dropped out of the set, or when the
   * planner has stopped planning.
   */
  const floors: readonly (readonly [keyof Coverage, number])[] = [
    ['requestsWithARoute', 400],
    ['requestsWithSeveralOptions', 100],
    ['requestsWithAnotherOption', 40],
    ['routes', 600],
    ['placeStops', 1500],
    ['routesOfOnePlace', 150],
    ['routesOfFivePlacesOrMore', 80],
    ['routesHoldingAPin', 100],
    ['routesWithABreakAskedFor', 50],
    ['routesWithABreakUnasked', 50],
    ['routesUnderADealbreaker', 200],
    ['routesOfSeveralMembers', 250],
    ['routesAtAnotherPace', 250],
    ['routesWithoutUnknownHours', 50],
    ['routesThatStayOutside', 60],
    ['stopsWithinKnownHours', 500],
    ['stopsWaitedFor', 80],
    ['stopsInATerritory', 100],
    ['stopsWarnedOfUnknownHours', 150],
    ['stopsWarnedOfAClosure', 60],
  ];

  it.each(floors)('covers %s: %i at least', (key, floor) => {
    expect(run.passed, 'The counts are those of a whole run.').toBe(true);
    expect(run.coverage[key]).toBeGreaterThanOrEqual(floor);
  });

  it.each(mixedScenarios)('holds the scenario %s two dozen times at least', (scenario) => {
    expect(run.coverage.scenarios[scenario]).toBeGreaterThanOrEqual(24);
  });

  it.each(infeasibleReasons)('is told "nothing fits" for the reason %s', (reason) => {
    expect(run.passed, 'The counts are those of a whole run.').toBe(true);
    expect(run.coverage.infeasible[reason]).toBeGreaterThanOrEqual(20);
  });
});

// ── The suite itself: each thing it is there to find, it finds ──────────────

const SEED = 20_261_205;

/** The first case of a scenario to which the planner answers with a Route of a Place or more. */
function plannedCase(scenario: Scenario): SuiteCase {
  const found = sampleCases(SEED, 40, scenario).find((suiteCase) => {
    const answer = planRoute({ ...suiteCase.problem, optionNumber: 0 });
    return answer.outcome === 'route' && answer.route.stops.length > 0;
  });
  if (found === undefined) throw new Error(`No case of "${scenario}" is planned.`);
  return found;
}

function firstCase(scenario: Scenario): SuiteCase {
  const [found] = sampleCases(SEED, 1, scenario);
  if (found === undefined) throw new Error(`No case of "${scenario}".`);
  return found;
}

const nothingFits = (
  reason: InfeasibleReason,
  relaxations: Extract<PlanningAnswer, { outcome: 'infeasible' }>['relaxations'] = [],
): PlanningAnswer => ({ outcome: 'infeasible', reason, relaxations });

/** The first option of the real planner, handed out under every number asked. */
const firstOptionOnly: Planner = (problem) => {
  const answer = planRoute({ ...problem, optionNumber: 0 });
  return answer.outcome === 'route'
    ? { ...answer, route: { ...answer.route, optionNumber: problem.optionNumber } }
    : answer;
};

function kindsFound(plan: Planner, suiteCase: SuiteCase): FindingKind[] {
  return checkCase(plan, suiteCase).findings.map((finding) => finding.kind);
}

/** By how many seconds the walk to the finish alone misses the time of the problem. */
function shortfallOf({ problem }: SuiteCase): number {
  const direct = problem.travel.seconds[0]?.[1] ?? 0;
  return (
    problem.startAt +
    secondsAtPace(direct, partyPacePercent(problem.party)) -
    latestFinishAt(problem)
  );
}

describe('the acceptance suite, on planners that answer wrongly', () => {
  const planned = plannedCase('town');
  const tooShort = firstCase('budget-below-travel');

  /** One planner per kind of finding, on a problem where the finding is due. */
  const wrong: readonly (readonly [FindingKind, string, SuiteCase, Planner])[] = [
    [
      'threw',
      'throws',
      planned,
      () => {
        throw new Error('The search gave up.');
      },
    ],
    [
      'not-the-contract',
      'answers with a fraction of a second',
      planned,
      (problem) => {
        const answer = planRoute(problem);
        return answer.outcome === 'route'
          ? { ...answer, route: { ...answer.route, finishAt: answer.route.finishAt + 0.5 } }
          : answer;
      },
    ],
    [
      'not-the-option-asked',
      'answers every number with its first option',
      planned,
      (problem) => planRoute({ ...problem, optionNumber: 0 }),
    ],
    ['no-first-option', 'has no first option', planned, () => ({ outcome: 'no-further-option' })],
    [
      'infeasible-for-one-option',
      'finds that nothing fits for one option only',
      planned,
      (problem) =>
        problem.optionNumber === 1 ? nothingFits('nothing-fits') : firstOptionOnly(problem),
    ],
    [
      'option-after-the-last',
      'has a third option and no second',
      planned,
      (problem) =>
        problem.optionNumber === 1 ? { outcome: 'no-further-option' } : firstOptionOnly(problem),
    ],
    ['same-route-twice', 'shows one Route under every number', planned, firstOptionOnly],
    [
      'reason-not-true',
      'says there is no path where there is one',
      planned,
      () => nothingFits('no-path'),
    ],
    [
      'reason-not-true',
      'says the budget is below the walk where the walk fits',
      planned,
      () => nothingFits('budget-below-travel', [{ relax: 'time-budget', addSeconds: 600 }]),
    ],
    [
      'reason-not-true',
      'blames a pinned Place where none is pinned',
      { ...planned, problem: { ...planned.problem, pinnedPlaceIds: [] } },
      () => nothingFits('pinned-do-not-fit'),
    ],
    [
      'reason-not-true',
      'says every Place is closed where there is no Place',
      {
        ...planned,
        problem: {
          ...planned.problem,
          candidates: [],
          pinnedPlaceIds: [],
          travel: withoutCandidates(planned.problem),
        },
      },
      () => nothingFits('all-closed'),
    ],
    [
      'relaxation-of-nothing',
      'offers to drop a Break nobody asked for',
      { ...planned, problem: { ...planned.problem, break: { required: false } } },
      () => nothingFits('nothing-fits', [{ relax: 'break' }]),
    ],
    [
      'relaxation-of-nothing',
      'offers to unpin a Place that is not pinned',
      planned,
      () =>
        nothingFits('nothing-fits', [{ relax: 'pinned-place', placeId: 'place-nobody-pinned' }]),
    ],
    [
      'relaxation-of-nothing',
      'states one second less than the walk needs',
      tooShort,
      () =>
        nothingFits('budget-below-travel', [
          { relax: 'time-budget', addSeconds: shortfallOf(tooShort) - 1 },
        ]),
    ],
    [
      'relaxation-of-nothing',
      'does not put the time to add first',
      tooShort,
      () =>
        nothingFits('budget-below-travel', [
          { relax: 'start-time', shiftSeconds: 600 },
          { relax: 'time-budget', addSeconds: shortfallOf(tooShort) },
        ]),
    ],
    [
      'a-place-fits',
      'says nothing fits where one Place does',
      firstCase('single-place'),
      () => nothingFits('nothing-fits'),
    ],
    [
      'not-what-the-problem-makes-true',
      'gives another reason than the one the problem was built for',
      firstCase('nothing-fits'),
      () => nothingFits('all-closed'),
    ],
    [
      'not-what-the-problem-makes-true',
      'walks to the finish where the problem was built to have no Route',
      firstCase('all-closed'),
      walkAlone,
    ],
  ];

  it.each(wrong)('finds "%s" in a planner that %s', (kind, _name, suiteCase, plan) => {
    expect(kindsFound(plan, suiteCase)).toContain(kind);
  });

  it('has such a planner for every kind of finding but a rejected Route, which the broken planners are for', () => {
    const proven = new Set(wrong.map(([kind]) => kind));

    expect(findingKinds.filter((kind) => !proven.has(kind))).toEqual(['rejected']);
  });

  it('accepts the time to add when it is what the walk needs', () => {
    const exact: Planner = () =>
      nothingFits('budget-below-travel', [
        { relax: 'time-budget', addSeconds: shortfallOf(tooShort) },
      ]);

    expect(kindsFound(exact, tooShort)).toEqual([]);
  });

  it('fails on one rejected Route among all the Routes of a run', () => {
    let calls = 0;
    let spoiled = false;
    /** The real planner, but for one Route: the first one after its hundredth answer. */
    const wrongOnce: Planner = (problem) => {
      const answer = planRoute(problem);
      calls += 1;
      if (spoiled || calls <= 100 || answer.outcome !== 'route') return answer;

      spoiled = true;
      return { ...answer, route: { ...answer.route, finishAt: answer.route.finishAt + 1 } };
    };

    const run = runAcceptance(wrongOnce, { cases: 200, shrink: false });

    expect(run.passed).toBe(false);
    expect(run.failure?.failedAfter).toBeGreaterThan(1);
    expect(run.failure?.findings.map((finding) => finding.kind)).toEqual(['rejected']);
    expect(run.failure?.findings[0]?.violations.map((violation) => violation.code)).toEqual([
      'schedule-mismatch',
    ]);
  });

  it('fails a planner that gave up on every request, though it shows no Route to reject', () => {
    const run = runAcceptance(() => nothingFits('nothing-fits'), { shrink: false });

    expect(run.passed).toBe(false);
    expect(run.failure?.findings.map((finding) => finding.kind)).toEqual(
      expect.arrayContaining(['a-place-fits']),
    );
  });

  it('prints the failing problem reduced, as a constant to paste into a test', () => {
    const run = runAcceptance(() => nothingFits('nothing-fits'), { cases: 200 });
    const printed = describeFailure(run);
    const pasted = /const problem: PlanningProblem = (\{[\s\S]*\});$/.exec(printed)?.[1];

    expect(printed).toContain('The acceptance suite failed on a problem of the scenario');
    expect(printed).toContain('a-place-fits');
    expect(run.failure?.shrinks).toBeGreaterThan(0);
    // What is printed is the problem itself, and it is small.
    expect(JSON.parse(pasted ?? 'null')).toEqual(run.failure?.suiteCase.problem);
    expect(run.failure?.suiteCase.problem.candidates.length).toBeLessThanOrEqual(2);
  });
});

/** A planner that answers every request with the walk from the start to the finish. */
const walkAlone: Planner = (problem) => {
  const seconds = secondsAtPace(
    problem.travel.seconds[0]?.[1] ?? 0,
    partyPacePercent(problem.party),
  );
  return {
    outcome: 'route',
    route: {
      origin: 'planner',
      travelMode: problem.travelMode,
      optionNumber: problem.optionNumber,
      character: 'classic',
      startAt: problem.startAt,
      stops: [],
      legs: [{ travelSeconds: seconds }],
      finishAt: problem.startAt + seconds,
    },
  };
};

/** The travel times of the start and the finish alone. */
function withoutCandidates(problem: SuiteCase['problem']): SuiteCase['problem']['travel'] {
  return {
    ...problem.travel,
    seconds: problem.travel.seconds.slice(0, 2).map((row) => row.slice(0, 2)),
  };
}

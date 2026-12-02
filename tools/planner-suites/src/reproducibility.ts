/**
 * The reproducibility suite (ADR-0006, points 2 and 9; ADR-0027, point 2;
 * `NFR-2`, `RTE-8`): the same request gives the same answer — the same bytes —
 * on every repetition, and however its candidates are listed.
 *
 * A repetition is not the same call made again in a row. Each round asks the
 * requests in another order and hands the planner a fresh copy of each
 * problem, so that an answer which leans on the request before, on the
 * identity of an object or on anything the planner kept is an answer that
 * changes.
 */
import { FIRST_OPTIONS, type PlanningProblem } from '@promenade/contracts';

import type { Planner } from './acceptance.ts';
import { type SuiteCase, sampleCases } from './scenarios.ts';

/** The seed and the size of the set the suite repeats. */
export const REPRODUCIBILITY_SEED = 20_261_203;
export const REPRODUCIBILITY_CASES = 60;
/** `NFR-2`: identical over ten repetitions. */
export const REPETITIONS = 10;
/**
 * The options asked of every request: the ones it is first answered with, and
 * "another option" once (`RTE-8`). An option is planned after all the options
 * before it, so each number more costs a whole plan more.
 */
export const OPTIONS_REPEATED = FIRST_OPTIONS + 1;
/** In how many other orders the candidates of each problem are listed. */
export const ORDERS = 3;

/** The problems the suite repeats: the same set on every run. */
export function reproducibilityCases(): SuiteCase[] {
  return sampleCases(REPRODUCIBILITY_SEED, REPRODUCIBILITY_CASES);
}

/** The first request that was answered in two ways. */
export interface Difference {
  readonly suiteCase: SuiteCase;
  readonly optionNumber: number;
  /** What was different about the second asking. */
  readonly asked: string;
  readonly first: string;
  readonly second: string;
}

/** A seeded generator of whole numbers below a bound; the suite draws its orders from it. */
function numbersFrom(seed: number): (bound: number) => number {
  let state = seed >>> 0;

  return (bound) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % bound;
  };
}

/** The positions below `count` in an order drawn from the seed. */
function shuffledOrder(count: number, seed: number): number[] {
  const next = numbersFrom(seed);
  const order = Array.from({ length: count }, (_, index) => index);

  for (let last = count - 1; last > 0; last -= 1) {
    const other = next(last + 1);
    const moved = order[last] ?? 0;
    order[last] = order[other] ?? 0;
    order[other] = moved;
  }
  return order;
}

/**
 * The same problem with its candidates listed in another order: the candidate
 * at position `i` is the one that stood at `order[i]`, and the matrix follows.
 */
export function reordered(problem: PlanningProblem, order: readonly number[]): PlanningProblem {
  const nodes = [0, 1, ...order.map((index) => index + 2)];

  return {
    ...problem,
    candidates: order.flatMap((index) => {
      const candidate = problem.candidates[index];
      return candidate === undefined ? [] : [candidate];
    }),
    travel: {
      ...problem.travel,
      seconds: nodes.map((from) => nodes.map((to) => problem.travel.seconds[from]?.[to] ?? null)),
    },
  };
}

/** A copy that shares no object with the problem. */
function copyOf(problem: PlanningProblem): PlanningProblem {
  return JSON.parse(JSON.stringify(problem)) as PlanningProblem;
}

/** The answer as its bytes; an error is an answer too, and must repeat as well. */
function bytesOf(plan: Planner, problem: PlanningProblem): string {
  try {
    return JSON.stringify(plan(problem));
  } catch (error) {
    return `threw ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
  }
}

/**
 * Asks every option of every request `rounds` times and returns the first
 * request whose answer changed, or `null` when every answer stood.
 */
export function repetitionDifference(
  plan: Planner,
  cases: readonly SuiteCase[],
  rounds: number = REPETITIONS,
): Difference | null {
  const first = new Map<string, string>();

  for (let round = 0; round < rounds; round += 1) {
    // The first round in the order of the set, every other in an order of its own.
    const order = round === 0 ? cases.map((_, index) => index) : shuffledOrder(cases.length, round);

    for (const index of order) {
      const suiteCase = cases[index];
      if (suiteCase === undefined) continue;

      for (let optionNumber = 0; optionNumber < OPTIONS_REPEATED; optionNumber += 1) {
        const key = `${index}:${optionNumber}`;
        const bytes = bytesOf(plan, { ...copyOf(suiteCase.problem), optionNumber });
        const before = first.get(key);

        if (before === undefined) first.set(key, bytes);
        else if (before !== bytes) {
          return {
            suiteCase,
            optionNumber,
            asked: `repetition ${round + 1} of ${rounds}`,
            first: before,
            second: bytes,
          };
        }
      }
    }
  }
  return null;
}

/**
 * Asks every option of every request with its candidates as listed, reversed
 * and in `orders - 1` drawn orders, and returns the first request whose
 * answer depended on the order, or `null`.
 */
export function orderDifference(
  plan: Planner,
  cases: readonly SuiteCase[],
  orders: number = ORDERS,
): Difference | null {
  for (const [index, suiteCase] of cases.entries()) {
    const count = suiteCase.problem.candidates.length;
    const listings = [
      {
        asked: 'the candidates reversed',
        order: Array.from({ length: count }, (_, position) => count - 1 - position),
      },
      ...Array.from({ length: orders - 1 }, (_, drawn) => ({
        asked: `the candidates shuffled (order ${drawn + 1})`,
        order: shuffledOrder(count, index * orders + drawn + 1),
      })),
    ];

    for (let optionNumber = 0; optionNumber < OPTIONS_REPEATED; optionNumber += 1) {
      const problem = { ...suiteCase.problem, optionNumber };
      const asListed = bytesOf(plan, problem);

      for (const { asked, order } of listings) {
        const bytes = bytesOf(plan, reordered(problem, order));
        if (bytes !== asListed) {
          return { suiteCase, optionNumber, asked, first: asListed, second: bytes };
        }
      }
    }
  }
  return null;
}

/** What a failed check prints: both answers, and the problem as a constant to paste. */
export function describeDifference(difference: Difference | null): string {
  if (difference === null) return 'Every answer was the same.';
  const { suiteCase, optionNumber, asked, first, second } = difference;

  return [
    `Option ${optionNumber} of a problem of the scenario "${suiteCase.scenario}" was answered in two ways.`,
    '',
    `  first:  ${first}`,
    `  ${asked}:  ${second}`,
    '',
    'The problem, ready to paste as a fixture:',
    '',
    `const problem: PlanningProblem = ${JSON.stringify(suiteCase.problem)};`,
  ].join('\n');
}

// ── Planners whose answers change ───────────────────────────────────────────

/** A planner that is not reproducible, and the check that must notice. */
export interface UnsteadyPlanner {
  /** What the planner does wrong, as the end of "a planner that …". */
  readonly name: string;
  readonly plan: Planner;
  readonly caughtBy: 'repetition' | 'order';
}

/**
 * Planners whose answer is not a function of the request alone, built around
 * one that works. They are what proves that this suite can fail.
 */
export function unsteadyPlanners(honest: Planner): UnsteadyPlanner[] {
  let calls = 0;
  let before = 0;

  return [
    {
      // What a clock or the engine's own randomness does to a search.
      name: 'draws on something that changes from call to call',
      caughtBy: 'repetition',
      plan: (problem) => {
        calls += 1;
        return honest({ ...problem, unusualPercent: (problem.unusualPercent + calls) % 101 });
      },
    },
    {
      // What a buffer that is not reset, or a cache with the wrong key, does.
      name: 'keeps something of the request before',
      caughtBy: 'repetition',
      plan: (problem) => {
        const kept = before;
        before = problem.unusualPercent;
        return honest({ ...problem, unusualPercent: kept });
      },
    },
    {
      // What a tie broken by position, or a loop one short, does.
      name: 'never looks at the candidate listed last',
      caughtBy: 'order',
      plan: (problem) => {
        const kept = problem.candidates.length - 1;
        const last = problem.candidates[kept];
        const pinned = last?.type === 'place' && problem.pinnedPlaceIds.includes(last.placeId);
        if (last === undefined || pinned) return honest(problem);

        return honest({
          ...problem,
          candidates: problem.candidates.slice(0, kept),
          travel: {
            ...problem.travel,
            seconds: problem.travel.seconds.slice(0, kept + 2).map((row) => row.slice(0, kept + 2)),
          },
        });
      },
    },
  ];
}

import {
  candidateId,
  candidateNode,
  FINISH_NODE,
  type PlanningAnswer,
  type PlanningProblem,
  type RouteViolation,
  START_NODE,
  stopCandidateId,
} from '@promenade/contracts';
import { planRoute } from '@promenade/planner';
import {
  buildSparseMatrix,
  MAX_CUT_OFF_SECONDS,
  type SparseMatrix,
  storedSeconds,
} from '@promenade/routing';
import { verifyRoute } from '@promenade/verifier';

/** One request of the corpus: a planning problem under a name. */
export interface CorpusEntry {
  readonly id: string;
  readonly problem: PlanningProblem;
}

/**
 * The problem's travel times as the sparse matrix `routing` looks times up
 * in: the nodes of the problem stand for the Places, in their numbering, and a
 * pair without a path is a pair that is not stored.
 */
function travelMatrix(problem: PlanningProblem): SparseMatrix {
  const rows = problem.travel.seconds;

  return buildSparseMatrix({
    travelMode: problem.travelMode,
    placeNode: rows.map((_, node) => node),
    cutOffSeconds: MAX_CUT_OFF_SECONDS,
    pairs: rows.flatMap((row, from) =>
      row.flatMap((seconds, to) =>
        seconds === null || from === to ? [] : [{ from, to, seconds, secondsNoStairs: seconds }],
      ),
    ),
  });
}

/** What the three packages say about one request of the corpus. */
export interface CorpusAnswer {
  readonly id: string;
  readonly answer: PlanningAnswer;
  /** What the verifier lists for the Route; empty for an answer without one. */
  readonly violations: readonly RouteViolation[];
  /** The time of every leg of the Route at normal pace, as `routing` stores it. */
  readonly legs: readonly (number | null)[];
}

/**
 * Everything the three packages say about one problem: the planner's answer,
 * what the verifier finds in it, and the time of every leg as `routing` looks
 * it up. This is the value whose bytes must not depend on the engine.
 */
export function answerProblem(entry: CorpusEntry): CorpusAnswer {
  const { problem } = entry;
  const answer = planRoute(problem);

  if (answer.outcome !== 'route') return { id: entry.id, answer, violations: [], legs: [] };

  const matrix = travelMatrix(problem);
  const nodeOf = new Map(
    problem.candidates.map((candidate, index) => [candidateId(candidate), candidateNode(index)]),
  );
  const nodes = [
    START_NODE,
    ...answer.route.stops.map((stop) => nodeOf.get(stopCandidateId(stop)) ?? START_NODE),
    FINISH_NODE,
  ];
  const legs = nodes
    .slice(1)
    .map((to, index) => storedSeconds(matrix, nodes[index] ?? START_NODE, to, false));

  return { id: entry.id, answer, violations: verifyRoute(problem, answer.route), legs };
}

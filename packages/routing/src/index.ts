/**
 * Travel times and paths over the data of a city version (ADR-0009).
 *
 * The package computes shortest paths over a compact graph and looks times up
 * in a sparse matrix between Places, on the server and on the device, behind
 * two ports that take the Travel Mode. It holds the one reader and the one
 * writer of the two binary files of a city version, so that their layout is
 * defined once (`docs/development.md`, "The base of Places and walking times").
 *
 * It obeys the rule of the planner and the verifier — integer arithmetic only
 * (ADR-0006, point 2) — and no function of it takes a coordinate: a node is an
 * index and a Place is an index.
 */
export { type FormatProblem, RoutingFormatError } from './errors.ts';
export {
  buildGraph,
  type GraphEdge,
  MAX_EDGE_DECISECONDS,
  type PedestrianGraph,
  reverseGraph,
  STAIRS_FLAG,
} from './graph.ts';
export { readGraph, writeGraph } from './graph-format.ts';
export { readMatrix, writeMatrix } from './matrix-format.ts';
export {
  type Endpoint,
  type ModeNotAvailable,
  type NoPath,
  type PairQuery,
  type PathQuery,
  type PathResult,
  type PathsPort,
  type ProblemNodesQuery,
  type ProblemTravelTimesResult,
  timeAtPace,
  type TravelTimeResult,
  type TravelTimesPort,
} from './ports.ts';
export { createRouting, type Routing } from './routing.ts';
export { PathSearch, type SearchOptions } from './search.ts';
export {
  buildSparseMatrix,
  computeSparseMatrix,
  type MatrixPair,
  MAX_CUT_OFF_SECONDS,
  NO_STAIRS_FREE_PATH,
  type SparseMatrix,
  storedSeconds,
} from './sparse-matrix.ts';

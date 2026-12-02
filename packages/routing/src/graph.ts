/**
 * The graph of a city in memory (ADR-0009, point 2): nodes by index, directed
 * edges with a whole cost and the attributes the planner needs. It holds no
 * coordinate — where a node lies on the ground is kept outside this package.
 */
import type { TravelMode } from '@promenade/contracts';

/** Bit 0 of an edge's flags: the edge is a stairway (the "no stairs" Dealbreaker). */
export const STAIRS_FLAG = 1;

/** The most an edge can cost: its cost is stored in 16 bits. */
export const MAX_EDGE_DECISECONDS = 65_535;

/**
 * A graph as the search reads it and as the `PGR` file stores it. The edges of
 * node `n` are those at `firstOut[n]` up to, not including, `firstOut[n + 1]`.
 */
export interface PedestrianGraph {
  /** The way of moving the costs were computed for. */
  readonly travelMode: TravelMode;
  readonly nodeCount: number;
  /** Directed edges: a street walked both ways is two. */
  readonly edgeCount: number;
  readonly firstOut: Uint32Array;
  /** The node each edge leads to. */
  readonly head: Uint32Array;
  /** Whole deciseconds at normal pace. */
  readonly cost: Uint16Array;
  /** Bit 0 is {@link STAIRS_FLAG}; a bit this package does not know is ignored. */
  readonly flags: Uint8Array;
}

/** One directed edge, as the builder of a graph takes it. */
export interface GraphEdge {
  readonly from: number;
  readonly to: number;
  /** Whole deciseconds at normal pace, from 0 to {@link MAX_EDGE_DECISECONDS}. */
  readonly deciseconds: number;
  readonly stairs: boolean;
}

function isIndexBelow(value: number, count: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < count;
}

function compareEdges(a: GraphEdge, b: GraphEdge): number {
  if (a.from !== b.from) return a.from - b.from;
  if (a.to !== b.to) return a.to - b.to;
  if (a.deciseconds !== b.deciseconds) return a.deciseconds - b.deciseconds;
  return Number(a.stairs) - Number(b.stairs);
}

/**
 * Builds a graph from its edges, in whatever order they come: the edges of a
 * node end up in ascending order of the node they lead to, then of cost, so
 * that two builds of the same streets give the same graph and the same file.
 */
export function buildGraph(streets: {
  readonly travelMode: TravelMode;
  readonly nodeCount: number;
  readonly edges: readonly GraphEdge[];
}): PedestrianGraph {
  const { travelMode, nodeCount } = streets;
  if (!Number.isInteger(nodeCount) || nodeCount < 0) {
    throw new RangeError(`A graph has a whole number of nodes, not ${nodeCount}.`);
  }
  for (const edge of streets.edges) {
    if (!isIndexBelow(edge.from, nodeCount) || !isIndexBelow(edge.to, nodeCount)) {
      throw new RangeError(
        `The edge ${edge.from} → ${edge.to} names a node outside the ${nodeCount} of the graph.`,
      );
    }
    if (!isIndexBelow(edge.deciseconds, MAX_EDGE_DECISECONDS + 1)) {
      throw new RangeError(
        `The edge ${edge.from} → ${edge.to} costs ${edge.deciseconds}: a cost is a whole number of deciseconds up to ${MAX_EDGE_DECISECONDS}.`,
      );
    }
  }

  const edges = [...streets.edges].sort(compareEdges);
  const edgeCount = edges.length;
  const firstOut = new Uint32Array(nodeCount + 1);
  const head = new Uint32Array(edgeCount);
  const cost = new Uint16Array(edgeCount);
  const flags = new Uint8Array(edgeCount);

  edges.forEach((edge, index) => {
    firstOut[edge.from + 1] = (firstOut[edge.from + 1] ?? 0) + 1;
    head[index] = edge.to;
    cost[index] = edge.deciseconds;
    flags[index] = edge.stairs ? STAIRS_FLAG : 0;
  });
  for (let node = 0; node < nodeCount; node += 1) {
    firstOut[node + 1] = (firstOut[node + 1] ?? 0) + (firstOut[node] ?? 0);
  }

  return { travelMode, nodeCount, edgeCount, firstOut, head, cost, flags };
}

/**
 * The same graph with every edge turned round. A search over it from a node
 * gives the times **towards** that node — what a walk to the finish needs,
 * since a street is not always walked both ways at the same cost.
 */
export function reverseGraph(graph: PedestrianGraph): PedestrianGraph {
  const { nodeCount, edgeCount } = graph;
  const firstOut = new Uint32Array(nodeCount + 1);
  const head = new Uint32Array(edgeCount);
  const cost = new Uint16Array(edgeCount);
  const flags = new Uint8Array(edgeCount);

  for (let edge = 0; edge < edgeCount; edge += 1) {
    const to = graph.head[edge] ?? 0;
    firstOut[to + 1] = (firstOut[to + 1] ?? 0) + 1;
  }
  for (let node = 0; node < nodeCount; node += 1) {
    firstOut[node + 1] = (firstOut[node + 1] ?? 0) + (firstOut[node] ?? 0);
  }

  // Going through the nodes in ascending order fills the edges of every node
  // in ascending order of the node they now lead to.
  const next = firstOut.slice(0, nodeCount);
  for (let from = 0; from < nodeCount; from += 1) {
    const end = graph.firstOut[from + 1] ?? 0;
    for (let edge = graph.firstOut[from] ?? 0; edge < end; edge += 1) {
      const to = graph.head[edge] ?? 0;
      const turned = next[to] ?? 0;
      next[to] = turned + 1;
      head[turned] = from;
      cost[turned] = graph.cost[edge] ?? 0;
      flags[turned] = graph.flags[edge] ?? 0;
    }
  }

  return { travelMode: graph.travelMode, nodeCount, edgeCount, firstOut, head, cost, flags };
}

/**
 * What is wrong with the arrays of a graph, or `null` when the search can walk
 * them safely: the edges of the nodes follow one another and cover every edge,
 * and every edge leads to a node of the graph.
 */
export function graphFault(graph: PedestrianGraph): string | null {
  const { nodeCount, edgeCount, firstOut, head } = graph;
  if (firstOut[0] !== 0 || firstOut[nodeCount] !== edgeCount) {
    return 'the edges of the nodes do not cover the edges of the graph';
  }
  for (let node = 0; node < nodeCount; node += 1) {
    if ((firstOut[node] ?? 0) > (firstOut[node + 1] ?? 0)) {
      return `the edges of node ${node} end before they start`;
    }
  }
  for (let edge = 0; edge < edgeCount; edge += 1) {
    if ((head[edge] ?? nodeCount) >= nodeCount) {
      return `edge ${edge} leads to a node that is not in the graph`;
    }
  }
  return null;
}

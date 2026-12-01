/**
 * Shortest paths from one node to every other (ADR-0009, point 3).
 *
 * Everything is a whole number. A path is summed in deciseconds and turned
 * into whole seconds once, at its end, rounded up — so a time is never the sum
 * of rounded seconds, and never less than the walk needs.
 *
 * The answer is a function of the graph alone (`NFR-2`): the queue orders
 * nodes by time and then by node index, and of two equally short ways into a
 * node the one through the lower node index is kept. Neither depends on the
 * order in which the edges are stored.
 */
import { type PedestrianGraph, STAIRS_FLAG } from './graph.ts';

/** The time of a node the search has not reached. */
const UNREACHED = 0xffff_ffff;

/**
 * The longest walk a search counts, in deciseconds: what 32 bits hold, less
 * the mark above. A walk longer than this — more than thirteen years — is "no
 * path".
 */
const MAX_PATH_DECISECONDS = 0xffff_fffe;

const DECISECONDS_PER_SECOND = 10;

/** Where a node is: not in the queue yet, or done with. Otherwise its position in the queue. */
const NOT_QUEUED = -1;
const SETTLED = -2;

const NO_PARENT = -1;

export interface SearchOptions {
  /** True for the "no stairs" Dealbreaker: no edge marked as stairs is walked. */
  readonly avoidStairs: boolean;
  /**
   * Nothing farther than this many seconds is reached: beyond it is "no path".
   * `null` searches as far as the streets go.
   */
  readonly cutOffSeconds: number | null;
  /**
   * A node to stop at: once its time is final the search ends, and only nodes
   * it has finished with are answered for. `null` searches everything.
   */
  readonly until: number | null;
}

/**
 * A searcher over one graph. It owns its arrays — sixteen bytes per node — and
 * reuses them: a search allocates nothing, and clears only what the search
 * before it touched. One searcher answers for its **last** search only.
 */
export class PathSearch {
  private readonly graph: PedestrianGraph;
  /** Deciseconds from the source, or {@link UNREACHED}. */
  private readonly time: Uint32Array;
  /** The node before each node on its path. */
  private readonly parent: Int32Array;
  /** A binary heap of nodes, the nearest first. */
  private readonly queue: Uint32Array;
  /** Position of each node in the queue, {@link NOT_QUEUED} or {@link SETTLED}. */
  private readonly position: Int32Array;
  private queued = 0;
  /** The nodes the last search reached, to be cleared before the next. */
  private readonly touched: Uint32Array;
  private touchedCount = 0;

  constructor(graph: PedestrianGraph) {
    this.graph = graph;
    this.time = new Uint32Array(graph.nodeCount).fill(UNREACHED);
    this.parent = new Int32Array(graph.nodeCount).fill(NO_PARENT);
    this.queue = new Uint32Array(graph.nodeCount);
    this.position = new Int32Array(graph.nodeCount).fill(NOT_QUEUED);
    this.touched = new Uint32Array(graph.nodeCount);
  }

  /** Searches from `source`. What the searcher answered before is forgotten. */
  run(source: number, options: SearchOptions): void {
    this.requireNode(source);
    if (options.until !== null) this.requireNode(options.until);
    const { cutOffSeconds } = options;
    if (cutOffSeconds !== null && !(Number.isInteger(cutOffSeconds) && cutOffSeconds >= 0)) {
      throw new RangeError(`A cut-off is a whole number of seconds, not ${cutOffSeconds}.`);
    }

    const limit =
      cutOffSeconds === null
        ? MAX_PATH_DECISECONDS
        : Math.min(MAX_PATH_DECISECONDS, cutOffSeconds * DECISECONDS_PER_SECOND);
    const avoided = options.avoidStairs ? STAIRS_FLAG : 0;
    const { firstOut, head, cost, flags } = this.graph;
    const { time, parent, position } = this;

    this.clear();
    time[source] = 0;
    this.touch(source);
    this.push(source);

    while (this.queued > 0) {
      const node = this.pop();
      position[node] = SETTLED;
      if (node === options.until) return;

      const nodeTime = time[node] ?? 0;
      const end = firstOut[node + 1] ?? 0;
      for (let edge = firstOut[node] ?? 0; edge < end; edge += 1) {
        if (((flags[edge] ?? 0) & avoided) !== 0) continue;

        const next = head[edge] ?? 0;
        const where = position[next] ?? SETTLED;
        if (where === SETTLED) continue;

        const nextTime = nodeTime + (cost[edge] ?? 0);
        if (nextTime > limit) continue;

        const known = time[next] ?? UNREACHED;
        if (nextTime < known) {
          if (known === UNREACHED) this.touch(next);
          time[next] = nextTime;
          parent[next] = node;
          if (where === NOT_QUEUED) this.push(next);
          else this.moveUp(where);
        } else if (nextTime === known && node < (parent[next] ?? NO_PARENT)) {
          // An equally short way in: the lower node index wins.
          parent[next] = node;
        }
      }
    }
  }

  /**
   * The time of the shortest path from the source of the last search to
   * `node`, in whole deciseconds; `null` when there is no path within the
   * cut-off, or when the search stopped before it finished with the node.
   */
  decisecondsTo(node: number): number | null {
    this.requireNode(node);
    return this.position[node] === SETTLED ? (this.time[node] ?? null) : null;
  }

  /** The same in whole seconds, rounded up — the one rounding of a path. */
  secondsTo(node: number): number | null {
    const deciseconds = this.decisecondsTo(node);
    return deciseconds === null ? null : Math.ceil(deciseconds / DECISECONDS_PER_SECOND);
  }

  /**
   * The nodes of the shortest path from the source of the last search to
   * `node`, both included; `null` exactly when {@link secondsTo} is.
   */
  pathTo(node: number): number[] | null {
    if (this.decisecondsTo(node) === null) return null;

    const path = [node];
    for (let before = this.parent[node] ?? NO_PARENT; before !== NO_PARENT;) {
      path.push(before);
      before = this.parent[before] ?? NO_PARENT;
    }
    return path.reverse();
  }

  private requireNode(node: number): void {
    if (!Number.isInteger(node) || node < 0 || node >= this.graph.nodeCount) {
      throw new RangeError(`${node} is no node of a graph of ${this.graph.nodeCount} nodes.`);
    }
  }

  private touch(node: number): void {
    this.touched[this.touchedCount] = node;
    this.touchedCount += 1;
  }

  private clear(): void {
    for (let index = 0; index < this.touchedCount; index += 1) {
      const node = this.touched[index] ?? 0;
      this.time[node] = UNREACHED;
      this.parent[node] = NO_PARENT;
      this.position[node] = NOT_QUEUED;
    }
    this.touchedCount = 0;
    this.queued = 0;
  }

  /** True when `a` leaves the queue before `b`: the shorter time, then the lower index. */
  private isBefore(a: number, b: number): boolean {
    const timeA = this.time[a] ?? UNREACHED;
    const timeB = this.time[b] ?? UNREACHED;
    return timeA < timeB || (timeA === timeB && a < b);
  }

  private push(node: number): void {
    this.queue[this.queued] = node;
    this.position[node] = this.queued;
    this.queued += 1;
    this.moveUp(this.queued - 1);
  }

  private pop(): number {
    const { queue, position } = this;
    const first = queue[0] ?? 0;
    this.queued -= 1;
    if (this.queued > 0) {
      const last = queue[this.queued] ?? 0;
      queue[0] = last;
      position[last] = 0;
      this.moveDown(0);
    }
    return first;
  }

  private moveUp(from: number): void {
    const { queue, position } = this;
    const node = queue[from] ?? 0;
    let at = from;
    while (at > 0) {
      const above = (at - 1) >> 1;
      const other = queue[above] ?? 0;
      if (!this.isBefore(node, other)) break;
      queue[at] = other;
      position[other] = at;
      at = above;
    }
    queue[at] = node;
    position[node] = at;
  }

  private moveDown(from: number): void {
    const { queue, position, queued } = this;
    const node = queue[from] ?? 0;
    let at = from;
    for (;;) {
      let below = 2 * at + 1;
      if (below >= queued) break;
      const right = below + 1;
      if (right < queued && this.isBefore(queue[right] ?? 0, queue[below] ?? 0)) below = right;
      const other = queue[below] ?? 0;
      if (!this.isBefore(other, node)) break;
      queue[at] = other;
      position[other] = at;
      at = below;
    }
    queue[at] = node;
    position[node] = at;
  }
}

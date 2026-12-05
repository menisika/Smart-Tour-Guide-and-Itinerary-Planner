import {
  NO_STAIRS_FREE_PATH,
  PathSearch,
  type PedestrianGraph,
  reverseGraph,
  type SparseMatrix,
} from '@promenade/routing';

/** The least walking times that join the Places of a city to a start and to a finish. */
export interface ReachOfPlaces {
  /**
   * Whole seconds at normal pace from the start to each Place, by its index,
   * through any chain of Places; `null` for a Place no chain reaches within
   * the limit.
   */
  readonly fromStart: readonly (number | null)[];
  /** The same from each Place to the finish. */
  readonly toFinish: readonly (number | null)[];
  /**
   * Whether the Place is walked to from the start, and from it to the finish,
   * in one go: both within the walking cut-off of the city, whatever the limit.
   */
  readonly inOneGo: readonly boolean[];
  /**
   * Whether the start and the finish lie farther apart than the walking
   * cut-off, with a limit beyond it: a request between them may be written
   * with the walks from the start and to the finish as far as the limit.
   */
  readonly endsApart: boolean;
}

/** A binary heap of Places by time, the nearest first. */
class NearestFirst {
  private readonly places: number[] = [];
  private readonly times: number[] = [];

  get size(): number {
    return this.places.length;
  }

  push(place: number, time: number): void {
    let at = this.places.length;
    this.places.push(place);
    this.times.push(time);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if ((this.times[parent] ?? 0) <= time) break;
      this.swap(at, parent);
      at = parent;
    }
  }

  pop(): { place: number; time: number } | null {
    const place = this.places[0];
    const time = this.times[0];
    if (place === undefined || time === undefined) return null;

    const lastPlace = this.places.pop();
    const lastTime = this.times.pop();
    if (this.places.length > 0 && lastPlace !== undefined && lastTime !== undefined) {
      this.places[0] = lastPlace;
      this.times[0] = lastTime;
      let at = 0;
      for (;;) {
        const left = 2 * at + 1;
        const right = left + 1;
        let least = at;
        if ((this.times[left] ?? Infinity) < (this.times[least] ?? Infinity)) least = left;
        if ((this.times[right] ?? Infinity) < (this.times[least] ?? Infinity)) least = right;
        if (least === at) break;
        this.swap(at, least);
        at = least;
      }
    }
    return { place, time };
  }

  private swap(a: number, b: number): void {
    const [place, time] = [this.places[a] ?? 0, this.times[a] ?? 0];
    this.places[a] = this.places[b] ?? 0;
    this.times[a] = this.times[b] ?? 0;
    this.places[b] = place;
    this.times[b] = time;
  }
}

/** The pairs of a matrix turned round: for each Place, the Places a stored pair comes from. */
interface PairsInto {
  readonly first: Uint32Array;
  readonly from: Uint32Array;
  /** The index of the pair in the matrix, to read its times. */
  readonly pair: Uint32Array;
}

function pairsInto(matrix: SparseMatrix): PairsInto {
  const { placeCount, pairCount, firstPair, to } = matrix;
  const first = new Uint32Array(placeCount + 1);
  for (let pair = 0; pair < pairCount; pair += 1) {
    const into = (to[pair] ?? 0) + 1;
    first[into] = (first[into] ?? 0) + 1;
  }
  for (let place = 0; place < placeCount; place += 1) {
    first[place + 1] = (first[place + 1] ?? 0) + (first[place] ?? 0);
  }

  const next = first.slice(0, placeCount);
  const from = new Uint32Array(pairCount);
  const pairOf = new Uint32Array(pairCount);
  for (let place = 0; place < placeCount; place += 1) {
    for (let pair = firstPair[place] ?? 0; pair < (firstPair[place + 1] ?? 0); pair += 1) {
      const into = to[pair] ?? 0;
      const slot = next[into] ?? 0;
      from[slot] = place;
      pairOf[slot] = pair;
      next[into] = slot + 1;
    }
  }
  return { first, from, pair: pairOf };
}

/**
 * Which Places of a city a Route between a start and a finish could hold at
 * all, as far as walking goes — so that a planning problem is written over
 * those and not over the whole city (ADR-0006, point 12: the area of one
 * Outing holds hundreds of candidates, a city thousands).
 *
 * The time to a Place is the least over every chain of Places, as the
 * planner's own rule counts it: the times of a city are a sparse matrix
 * (ADR-0009, point 4), and a Place beyond the walking cut-off of the start is
 * still reached through a Place between. Where the caller asks, and the
 * cut-off does not join the start and the finish, a Place is also walked to
 * straight from the start and on straight to the finish as far as the limit,
 * as the travel times of the problem are searched for then. Visits are not counted and every
 * Place may stand in a chain, so the answer is never more than the planner
 * would count: a Place left out here is one no Route of the request can hold.
 *
 * It belongs to one version of a city and to one thread: its searchers are
 * reused from one question to the next.
 */
export class PlaceReach {
  private forward: PathSearch | null = null;
  private backward: PathSearch | null = null;
  private into: PairsInto | null = null;

  constructor(
    private readonly graph: PedestrianGraph,
    private readonly matrix: SparseMatrix,
  ) {}

  /**
   * The least times within `limitSeconds` at normal pace: a Place farther
   * than that from the start is `null` in `fromStart`, and likewise for the
   * finish. The search stops there, so a short Outing in a large city looks
   * at its own surroundings only.
   */
  between(
    startNode: number,
    finishNode: number,
    avoidStairs: boolean,
    limitSeconds: number,
    endsAsFarAsTheLimit = false,
  ): ReachOfPlaces {
    const { matrix } = this;
    const within = { avoidStairs, cutOffSeconds: matrix.cutOffSeconds, until: null };
    const stored = avoidStairs ? matrix.secondsNoStairs : matrix.seconds;
    const timeOf = (pair: number): number | null => {
      const seconds = stored[pair] ?? NO_STAIRS_FREE_PATH;
      return avoidStairs && seconds === NO_STAIRS_FREE_PATH ? null : seconds;
    };

    // The walks within the cut-off say which Places are walked to in one go.
    // Where the caller asks and the cut-off does not join the start and the
    // finish, the walks from the start and to the finish go as far as the
    // limit, as the travel times of the problem then do (S1.1-12).
    this.forward ??= new PathSearch(this.graph);
    this.forward.run(startNode, within);
    const along = this.forward;
    const inReach = (search: PathSearch) =>
      Array.from({ length: matrix.placeCount }, (_, place) =>
        search.secondsTo(matrix.placeNode[place] ?? 0),
      );
    const outwardInOneGo = inReach(along);
    const endsApart = limitSeconds > matrix.cutOffSeconds && along.secondsTo(finishNode) === null;
    const apart = endsAsFarAsTheLimit && endsApart;
    const farther = { avoidStairs, cutOffSeconds: limitSeconds, until: null };
    if (apart) along.run(startNode, farther);
    const outward = apart ? inReach(along) : outwardInOneGo;
    const fromStart = this.least(outward, limitSeconds, (place, visit) => {
      for (
        let pair = matrix.firstPair[place] ?? 0;
        pair < (matrix.firstPair[place + 1] ?? 0);
        pair += 1
      ) {
        visit(matrix.to[pair] ?? 0, timeOf(pair));
      }
    });

    this.backward ??= new PathSearch(reverseGraph(this.graph));
    this.backward.run(finishNode, within);
    const against = this.backward;
    const homewardInOneGo = inReach(against);
    if (apart) against.run(finishNode, farther);
    const homeward = apart ? inReach(against) : homewardInOneGo;
    this.into ??= pairsInto(matrix);
    const into = this.into;
    const toFinish = this.least(homeward, limitSeconds, (place, visit) => {
      for (let slot = into.first[place] ?? 0; slot < (into.first[place + 1] ?? 0); slot += 1) {
        visit(into.from[slot] ?? 0, timeOf(into.pair[slot] ?? 0));
      }
    });

    return {
      fromStart,
      toFinish,
      inOneGo: outwardInOneGo.map(
        (seconds, place) => seconds !== null && homewardInOneGo[place] !== null,
      ),
      endsApart,
    };
  }

  /** The least time of every Place from one end, given the direct times and the pairs to follow. */
  private least(
    direct: readonly (number | null)[],
    limitSeconds: number,
    neighbours: (place: number, visit: (other: number, seconds: number | null) => void) => void,
  ): (number | null)[] {
    const { placeCount } = this.matrix;
    const least = Array.from<number | null>({ length: placeCount }).fill(null);
    const settled = new Uint8Array(placeCount);
    const queue = new NearestFirst();

    for (let place = 0; place < placeCount; place += 1) {
      const seconds = direct[place] ?? null;
      if (seconds === null || seconds > limitSeconds) continue;
      least[place] = seconds;
      queue.push(place, seconds);
    }

    for (let next = queue.pop(); next !== null; next = queue.pop()) {
      const { place, time } = next;
      if (settled[place] === 1) continue;
      settled[place] = 1;

      neighbours(place, (other, seconds) => {
        if (seconds === null || settled[other] === 1) return;
        const through = time + seconds;
        const known = least[other] ?? null;
        if (through > limitSeconds || (known !== null && known <= through)) return;
        least[other] = through;
        queue.push(other, through);
      });
    }
    return least;
  }
}

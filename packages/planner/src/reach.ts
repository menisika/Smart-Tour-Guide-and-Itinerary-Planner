import {
  candidateNode,
  FINISH_NODE,
  latestFinishAt,
  NORMAL_PACE_PERCENT,
  partyPacePercent,
  type PlanningProblem,
  secondsAtPace,
  START_NODE,
} from '@promenade/contracts';

/**
 * Why a candidate cannot be on any Route of a problem although nothing
 * forbids it: no way leads there and on, the way alone takes more than the
 * time there is, or it is not open for the length of a visit while the Party
 * could be there.
 */
export type Misfit = 'no-path' | 'over-budget' | 'closed';

/** What {@link leastTimes} holds for a node no chain of legs reaches. */
const UNREACHED = -1;

/** The side of the square blocks a matrix is turned round in ({@link legsTowards}). */
const BLOCK = 64;

/** The legs towards every node of each matrix, made once for the matrix. */
const towardsByMatrix = new WeakMap<PlanningProblem['travel']['seconds'], Int32Array>();

/**
 * The matrix turned round, in one block of memory: the leg from `from` to
 * `to` at `to * size + from`, in whole seconds at normal pace, or
 * {@link UNREACHED} where the matrix has none.
 *
 * The least times towards the finish read, for each node settled, the legs
 * that lead into it — a column of the matrix, one value from each of its
 * rows. Read from the rows of the first city's thousands of candidates, a
 * column costs a miss of the cache for every value; read from here, it is one
 * run of memory. A matrix is turned round once, whatever number of options
 * and plans read it, and in square blocks, so that the writes stay near.
 */
function legsTowards(seconds: PlanningProblem['travel']['seconds']): Int32Array {
  const known = towardsByMatrix.get(seconds);
  if (known !== undefined) return known;

  const size = seconds.length;
  const towards = new Int32Array(size * size).fill(UNREACHED);
  for (let fromBlock = 0; fromBlock < size; fromBlock += BLOCK) {
    const fromEnd = Math.min(size, fromBlock + BLOCK);
    for (let toBlock = 0; toBlock < size; toBlock += BLOCK) {
      const toEnd = Math.min(size, toBlock + BLOCK);
      for (let from = fromBlock; from < fromEnd; from += 1) {
        const row = seconds[from];
        if (row === undefined) continue;
        for (let to = toBlock; to < toEnd; to += 1) {
          const leg = row[to];
          if (leg !== undefined && leg !== null) towards[to * size + from] = leg;
        }
      }
    }
  }
  towardsByMatrix.set(seconds, towards);
  return towards;
}

/**
 * The least time from one end of a Route to every stop, through any number of
 * other stops, each of which takes the time of its visit; {@link UNREACHED}
 * where no chain leads.
 *
 * The legs are those of the matrix at the pace of the Party: from the end
 * outwards, read along the rows of the matrix, or from every stop towards the
 * end, read from the matrix turned round ({@link legsTowards}). Every time is
 * a whole number of seconds and no leg is negative, so the order in which
 * equal nodes are settled changes no result.
 *
 * The matrix is dense, so is the search: each node settled looks at every
 * stop not settled yet once, and the nearest of them is found in the same
 * pass. The stops not settled are kept together at the front of one list, so
 * that a pass reads no stop settled before it. Nothing is allocated per step
 * — a request of the first city has thousands of stops.
 */
function leastTimes(
  seconds: PlanningProblem['travel']['seconds'],
  pace: number,
  end: number,
  stops: readonly number[],
  stay: readonly number[],
  direction: 'outwards' | 'towards',
): number[] {
  const size = seconds.length;
  const towards = direction === 'towards' ? legsTowards(seconds) : null;
  const atPace = pace !== NORMAL_PACE_PERCENT;
  const least = Array.from<number>({ length: size }).fill(UNREACHED);
  least[end] = 0;
  // The stops not settled are `open[0]` to `open[left - 1]`.
  const open = Int32Array.from(stops);
  let left = open.length;

  let nearest = end;
  for (;;) {
    const leaving = (least[nearest] ?? 0) + (stay[nearest] ?? 0);
    const row = seconds[nearest];
    const into = nearest * size;

    let next = UNREACHED;
    let nextTime = 0;
    for (let at = 0; at < left; at += 1) {
      const stop = open[at] ?? 0;
      const leg = towards === null ? (row?.[stop] ?? null) : (towards[into + stop] ?? UNREACHED);
      let time = least[stop] ?? UNREACHED;
      if (leg !== null && leg !== UNREACHED) {
        // `secondsAtPace` of `contracts`, written out: it is the step done most often of all.
        const arrival = leaving + (atPace ? Math.ceil((leg * pace) / NORMAL_PACE_PERCENT) : leg);
        if (time === UNREACHED || arrival < time) {
          time = arrival;
          least[stop] = arrival;
        }
      }
      if (time !== UNREACHED && (next === UNREACHED || time < nextTime)) {
        next = at;
        nextTime = time;
      }
    }
    if (next === UNREACHED) return least;
    nearest = open[next] ?? 0;
    left -= 1;
    open[next] = open[left] ?? 0;
  }
}

/**
 * The rule that tells whether a candidate can be on a Route at all (ADR-0006,
 * point 12): reached from the start and left for the finish inside the time
 * budget less the buffer, at the pace of the Party, with its visit inside one
 * opening interval.
 *
 * The time to a candidate is the least over every chain of stops, not the
 * direct leg alone: the travel times of a city are a sparse matrix (ADR-0009,
 * point 4), so a pair without a time of its own may still be joined through a
 * stop between. Where the direct leg is the shortest way, as it is among
 * walking times, the two are the same. Waiting at the stops between is not
 * counted, so the rule never leaves out a candidate that some Route could
 * hold.
 *
 * `isStop` says which candidates a Route may stand at, by their position in
 * the problem; the rule answers for those only.
 */
export function fitRule(
  problem: PlanningProblem,
  isStop: (candidateIndex: number) => boolean,
): (candidateIndex: number) => Misfit | null {
  const pace = partyPacePercent(problem.party);
  const size = problem.candidates.length + 2;

  /** The time of a visit by node; nothing at the start and at the finish. */
  const stay: number[] = Array.from<number>({ length: size }).fill(0);
  const stops: number[] = [];
  problem.candidates.forEach((candidate, candidateIndex) => {
    const node = candidateNode(candidateIndex);
    // Pace changes the time at a Place and not the length of a Break.
    stay[node] =
      candidate.type === 'place'
        ? secondsAtPace(candidate.visitSeconds, pace)
        : candidate.visitSeconds;
    if (isStop(candidateIndex)) stops.push(node);
  });

  const { seconds } = problem.travel;
  const fromStart = leastTimes(seconds, pace, START_NODE, stops, stay, 'outwards');
  const toFinish = leastTimes(seconds, pace, FINISH_NODE, stops, stay, 'towards');
  const deadline = latestFinishAt(problem);

  return (candidateIndex) => {
    const candidate = problem.candidates[candidateIndex];
    const node = candidateNode(candidateIndex);
    const there = fromStart[node] ?? UNREACHED;
    const onward = toFinish[node] ?? UNREACHED;
    if (candidate === undefined || there === UNREACHED || onward === UNREACHED) return 'no-path';

    const earliestArrival = problem.startAt + there;
    const latestDeparture = deadline - onward;
    const visit = stay[node] ?? 0;
    if (earliestArrival + visit > latestDeparture) return 'over-budget';
    if (candidate.hours.confidence === 'unknown') return null;

    for (const interval of candidate.hours.intervals) {
      const visitStart = Math.max(earliestArrival, interval.opensAt);
      if (visitStart + visit <= Math.min(latestDeparture, interval.closesAt)) return null;
    }
    return 'closed';
  };
}

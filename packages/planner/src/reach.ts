import {
  candidateNode,
  FINISH_NODE,
  latestFinishAt,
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

/**
 * The least time from one end of a Route to every stop, through any number of
 * other stops, each of which takes the time of its visit.
 *
 * `legBetween(settled, next)` is the time of the leg that joins a node whose
 * least time is known to the next one, or `null` when the matrix has no such
 * leg. Every time is a whole number of seconds, so the order in which equal
 * nodes are settled changes no result.
 */
function leastTimes(
  size: number,
  end: number,
  stops: readonly number[],
  stay: readonly number[],
  legBetween: (settled: number, next: number) => number | null,
): (number | null)[] {
  const least = Array.from<number | null>({ length: size }).fill(null);
  const settled = Array.from<boolean>({ length: size }).fill(false);
  least[end] = 0;

  for (;;) {
    let nearest: number | null = null;
    let nearestTime = 0;
    for (const node of [end, ...stops]) {
      const time = least[node] ?? null;
      if (settled[node] === true || time === null) continue;
      if (nearest === null || time < nearestTime) {
        nearest = node;
        nearestTime = time;
      }
    }
    if (nearest === null) return least;

    settled[nearest] = true;
    const leaving = nearestTime + (stay[nearest] ?? 0);
    for (const next of stops) {
      if (settled[next] === true) continue;
      const leg = legBetween(nearest, next);
      if (leg === null) continue;

      const known = least[next] ?? null;
      if (known === null || leaving + leg < known) least[next] = leaving + leg;
    }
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

  const leg = (from: number, to: number): number | null => {
    const seconds = problem.travel.seconds[from]?.[to];
    return seconds === undefined || seconds === null ? null : secondsAtPace(seconds, pace);
  };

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

  const fromStart = leastTimes(size, START_NODE, stops, stay, (settled, next) =>
    leg(settled, next),
  );
  const toFinish = leastTimes(size, FINISH_NODE, stops, stay, (settled, next) =>
    leg(next, settled),
  );
  const deadline = latestFinishAt(problem);

  return (candidateIndex) => {
    const candidate = problem.candidates[candidateIndex];
    const node = candidateNode(candidateIndex);
    const there = fromStart[node] ?? null;
    const onward = toFinish[node] ?? null;
    if (candidate === undefined || there === null || onward === null) return 'no-path';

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

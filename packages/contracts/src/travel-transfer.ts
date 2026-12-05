/**
 * The travel times of a planning problem as one block of memory, so that a
 * problem crosses into a thread of the planner pool without copying a row of
 * the matrix at a time (`S1.1-12`). A request of the first city holds
 * thousands of candidates: its matrix has millions of times, and copying them
 * as rows of numbers and `null` cost more than planning the request did.
 *
 * Only the form changes. The times written here and read back are the same
 * whole seconds and the same "no path", so a Route planned from either is the
 * same Route (`NFR-2`).
 */

/** What stands for "no path" in {@link FlatTravelTimes}: no number of seconds is negative. */
export const NO_TRAVEL_TIME = -1;

/** The largest time the flat form holds: the largest whole number of 32 bits. */
const LARGEST_TIME = 0x7f_ff_ff_ff;

/** The travel times of a problem in one block: the time from `from` to `to` at `from * size + to`. */
export interface FlatTravelTimes {
  /** The number of nodes: the start, the finish and every candidate. */
  readonly size: number;
  /** Whole seconds at normal pace, or {@link NO_TRAVEL_TIME}. */
  readonly seconds: Int32Array;
}

/**
 * The matrix of a problem as one block. A time that is not a whole number of
 * seconds from 0 to 2³¹ − 1, and a row of another length, are refused: they
 * are no matrix of a planning problem.
 */
export function flattenTravelTimes(
  seconds: readonly (readonly (number | null)[])[],
): FlatTravelTimes {
  const size = seconds.length;
  const flat = new Int32Array(size * size);
  seconds.forEach((row, from) => {
    if (row.length !== size) {
      throw new RangeError(`Row ${from} of a matrix of ${size} nodes has ${row.length} times.`);
    }
    const first = from * size;
    for (let to = 0; to < size; to += 1) {
      const time = row[to] ?? null;
      if (time === null) {
        flat[first + to] = NO_TRAVEL_TIME;
      } else if (Number.isSafeInteger(time) && time >= 0 && time <= LARGEST_TIME) {
        flat[first + to] = time;
      } else {
        throw new RangeError(`${time} from ${from} to ${to} is no time of a planning problem.`);
      }
    }
  });
  return { size, seconds: flat };
}

/** The matrix of a problem again, as `PlanningProblem['travel']['seconds']` holds it. */
export function unflattenTravelTimes(flat: FlatTravelTimes): (number | null)[][] {
  const { size, seconds } = flat;
  if (seconds.length !== size * size) {
    throw new RangeError(`${seconds.length} times are no matrix of ${size} nodes.`);
  }
  const rows: (number | null)[][] = [];
  for (let from = 0; from < size; from += 1) {
    const row = Array<number | null>(size).fill(null);
    const first = from * size;
    for (let to = 0; to < size; to += 1) {
      const time = seconds[first + to] ?? NO_TRAVEL_TIME;
      if (time !== NO_TRAVEL_TIME) row[to] = time;
    }
    rows.push(row);
  }
  return rows;
}

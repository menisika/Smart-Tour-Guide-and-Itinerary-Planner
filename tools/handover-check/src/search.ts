/**
 * Finds a Route request one of whose options has exactly the number of stops
 * the check wants. The planner fills the time it is given, so the number of
 * stops grows with the length of the Outing: from a first length, the next
 * is the one the stops offered so far say would hold the number, kept
 * between the lengths known to give too few and too many; then the lengths
 * around the closest are tried a few minutes apart, and further options of
 * it, until an option has exactly as many. Long Outings are avoided, since
 * the planner may run out of time on one: a request it stopped counts as too
 * long. The planner answers the same request with the same Routes, so the
 * search ends on the same Route each time on the same version of a city.
 */

/** What is asked: the length of the Outing, and which option (0 for the first ones). */
export interface Probe {
  readonly durationSeconds: number;
  readonly optionNumber: number;
}

/** What a request offered: the options, each by its number and how many stops it has. */
export interface Offered {
  readonly requestId: string;
  readonly options: readonly { readonly optionNumber: number; readonly stops: number }[];
  /** The planner was stopped before it answered: the Outing is too long for it. */
  readonly timedOut?: boolean;
}

/** Sends a request of `probe`; no option is an answer with none — nothing fits, or no further one. */
export type Ask = (probe: Probe) => Promise<Offered>;

export interface SearchBounds {
  /** The length of the Outing asked for first, in seconds. */
  readonly firstSeconds: number;
  /** The shortest and the longest Outing asked for, in seconds. */
  readonly minSeconds: number;
  readonly maxSeconds: number;
  /** The grain of the lengths asked for, and how far apart the lengths around the closest are, in seconds. */
  readonly fineSeconds: number;
  /** How far on each side of the closest length the fine lengths go, in seconds. */
  readonly aroundSeconds: number;
  /** The further options tried at the closest length: their numbers. */
  readonly furtherOptions: readonly number[];
  /** The most requests the search sends. */
  readonly maxAsks: number;
}

export const DEFAULT_BOUNDS: SearchBounds = {
  firstSeconds: 3 * 3_600,
  minSeconds: 3_600,
  maxSeconds: 10 * 3_600,
  fineSeconds: 300,
  aroundSeconds: 900,
  furtherOptions: [3, 4, 5],
  maxAsks: 30,
};

export interface Found {
  readonly requestId: string;
  readonly optionNumber: number;
  readonly durationSeconds: number;
  /** How many requests the search sent. */
  readonly asks: number;
}

/** What one length of the Outing gave: the stops of its options, or that the planner was stopped. */
export interface Seen {
  readonly durationSeconds: number;
  readonly stops: number[];
  timedOut: boolean;
}

/** The search found no option of `wanted` stops: what it saw, by length of the Outing. */
export class NoRouteOfStops extends Error {
  readonly wanted: number;
  readonly seen: readonly Seen[];

  constructor(wanted: number, seen: readonly Seen[]) {
    super(
      `No option of ${String(wanted)} stops was offered. Stops seen by length of the Outing: ${
        seen
          .map(
            (one) =>
              `${String(one.durationSeconds / 60)} min: ${one.timedOut ? 'the planner ran out of time' : one.stops.join(', ') || 'nothing fits'}`,
          )
          .join('; ') || 'none'
      }.`,
    );
    this.name = 'NoRouteOfStops';
    this.wanted = wanted;
    this.seen = seen;
  }
}

export async function findRoute(
  ask: Ask,
  wanted: number,
  bounds: SearchBounds = DEFAULT_BOUNDS,
): Promise<Found> {
  const seen: Seen[] = [];
  let asks = 0;

  /** Asks once; the option of `wanted` stops it offered, else what the length gave. */
  const tryProbe = async (probe: Probe): Promise<Found | Seen> => {
    asks += 1;
    const offered = await ask(probe);
    let entry = seen.find((one) => one.durationSeconds === probe.durationSeconds);
    if (entry === undefined) {
      entry = { durationSeconds: probe.durationSeconds, stops: [], timedOut: false };
      seen.push(entry);
    }
    entry.stops.push(...offered.options.map((option) => option.stops));
    entry.timedOut ||= offered.timedOut === true;
    const match = offered.options.find((option) => option.stops === wanted);
    return match === undefined
      ? entry
      : {
          requestId: offered.requestId,
          optionNumber: match.optionNumber,
          durationSeconds: probe.durationSeconds,
          asks,
        };
  };
  const isFound = (result: Found | Seen): result is Found => 'requestId' in result;
  const grain = (seconds: number) => Math.round(seconds / bounds.fineSeconds) * bounds.fineSeconds;
  const mean = (values: readonly number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  /** How far a length's options are from the number: the closest is tried around. */
  const distance = (one: Seen) =>
    one.timedOut || one.stops.length === 0
      ? Number.POSITIVE_INFINITY
      : Math.abs(mean(one.stops) - wanted);

  // Towards the number: too few stops go longer, too many or out of time go shorter.
  let tooShort = bounds.minSeconds - bounds.fineSeconds;
  let tooLong = bounds.maxSeconds + bounds.fineSeconds;
  let duration = grain(bounds.firstSeconds);
  while (asks < bounds.maxAsks) {
    const result = await tryProbe({ durationSeconds: duration, optionNumber: 0 });
    if (isFound(result)) return result;
    let guess: number;
    if (result.timedOut || (result.stops.length > 0 && Math.min(...result.stops) > wanted)) {
      tooLong = Math.min(tooLong, duration);
      guess =
        result.stops.length > 0 && !result.timedOut
          ? (duration * wanted) / mean(result.stops)
          : (Math.max(tooShort, bounds.minSeconds) + duration) / 2;
    } else if (result.stops.length === 0 || Math.max(...result.stops) < wanted) {
      tooShort = Math.max(tooShort, duration);
      guess =
        result.stops.length > 0
          ? (duration * wanted) / Math.max(1, mean(result.stops))
          : duration * 1.5;
    } else {
      break;
    }
    const next = Math.min(
      tooLong - bounds.fineSeconds,
      Math.max(tooShort + bounds.fineSeconds, grain(guess)),
    );
    if (next <= tooShort || next >= tooLong || seen.some((one) => one.durationSeconds === next)) {
      break;
    }
    duration = next;
  }

  // Around the closest length, a few minutes apart, nearest first; then its further options.
  const closest = [...seen].sort((one, other) => distance(one) - distance(other))[0];
  if (closest !== undefined && Number.isFinite(distance(closest))) {
    const around: number[] = [];
    for (
      let offset = bounds.fineSeconds;
      offset <= bounds.aroundSeconds;
      offset += bounds.fineSeconds
    ) {
      around.push(closest.durationSeconds - offset, closest.durationSeconds + offset);
    }
    for (const length of around) {
      if (asks >= bounds.maxAsks) break;
      if (length < bounds.minSeconds || length > bounds.maxSeconds) continue;
      if (seen.some((one) => one.durationSeconds === length)) continue;
      const result = await tryProbe({ durationSeconds: length, optionNumber: 0 });
      if (isFound(result)) return result;
    }
    for (const optionNumber of bounds.furtherOptions) {
      if (asks >= bounds.maxAsks) break;
      const result = await tryProbe({ durationSeconds: closest.durationSeconds, optionNumber });
      if (isFound(result)) return result;
    }
  }

  throw new NoRouteOfStops(
    wanted,
    [...seen].sort((one, other) => one.durationSeconds - other.durationSeconds),
  );
}

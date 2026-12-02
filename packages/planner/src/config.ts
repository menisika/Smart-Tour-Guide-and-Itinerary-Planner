import { type RouteCharacter, SCORE_SCALE } from '@promenade/contracts';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/** The most a bound of the seeded generator may be; see `random.ts`. */
const MAX_DRAW_BOUND = 65_536;

/**
 * What sets one option of a request apart from the others (`RTE-7`): the
 * request is planned as it is, but for these numbers.
 */
export interface OptionProfile {
  /** What the interface calls the option. */
  readonly character: RouteCharacter;
  /**
   * Added to the familiar ↔ unusual setting of the request, in points of per
   * cent; the sum is kept between 0 and 100. Below zero the option leans to
   * the most viewed Places more than the request does, above zero less.
   */
  readonly unusualShift: number;
  /**
   * The share of the time of the request the Route may take, in per cent.
   * Below 100 the option holds fewer stops and ends with time to spare; where
   * what must be on the Route does not fit into that share, or nothing new
   * does, the option takes the whole time.
   */
  readonly timeSharePercent: number;
}

/**
 * The numbers of the planner that are not in a request: what a Route is a
 * function of besides the request, the city data and the scores of its Places
 * (ADR-0006, points 2 and 12; `NFR-2`).
 *
 * A configuration is a version. A Route is stored with the identifier of the
 * one it was planned with (`versions.plannerConfigId`), so a version that has
 * planned a Route is never edited: a change of any number is a new entry of
 * {@link plannerConfigs} with a new identifier.
 */
export interface PlannerConfig {
  readonly id: string;
  /**
   * The integer that stands for 1 in the score of a candidate: a theme a
   * member likes fully, at a Place that fits it fully. Theme weights and theme
   * scores arrive at `SCORE_SCALE`; their product is brought to this scale.
   */
  readonly scoreScale: number;
  /**
   * The weight of popularity, in the fixed point of `SCORE_SCALE`: what the
   * most viewed Place gains with the familiar ↔ unusual setting fully at
   * familiar, and loses with it fully at unusual (`RTE-14`).
   */
  readonly popularityWeight: number;
  /** The rule that reduces the candidates before the search (ADR-0006, point 12). */
  readonly preselection: {
    /** The most Places the search works on. */
    readonly limit: number;
    /** The most Places of one kind among them, so that no kind fills the list. */
    readonly kindCeiling: number;
  };
  /**
   * The share of the time budget kept free for uncertainty, in per cent
   * (`RTE-5`). Whoever writes a planning problem states its buffer with
   * {@link bufferSecondsOf}; the planner and the verifier read it from the
   * problem.
   */
  readonly bufferPercent: number;
  readonly breaks: {
    /**
     * A Route that lasts longer than this, from the start to the finish, holds
     * a Break even when the request asks for none (`RTE-5`).
     */
    readonly afterSeconds: number;
  };
  readonly monotony: {
    /**
     * The most Places of one kind in a row. Every Place beyond it lowers the
     * objective before anything else is weighed, unless the request asks for
     * the kind (`RTE-15`).
     */
    readonly runLength: number;
  };
  /** The budget of the search. It is counted in steps and never in time (ADR-0006, point 2). */
  readonly search: {
    /** How many times the Route is shaken and improved again. */
    readonly iterations: number;
    /** After this many iterations that found nothing better, the search goes back to its best Route. */
    readonly returnAfter: number;
    /** The most stops one shake takes off the Route. */
    readonly maxRemoved: number;
    /**
     * The most moves one improvement of the Route takes. It ends sooner, when
     * no move helps; the bound is what makes the work of a search finite by
     * count and not by argument.
     */
    readonly maxMoves: number;
    /** The most steps of the exact search for an order of the pinned Places. */
    readonly coreSteps: number;
  };
  /** The options of one request (`RTE-7`, `RTE-8`; ADR-0006, point 5). */
  readonly options: {
    /**
     * The profile of each option, in the order of the option numbers. An
     * option whose number is beyond the last takes them in turn again.
     */
    readonly profiles: readonly OptionProfile[];
    /**
     * The most two options of one request share: the Places both hold, not
     * counting the pinned ones, in per cent of those of the shorter of the
     * two. An option that would share more is not offered.
     */
    readonly maxSharedPercent: number;
    /**
     * The most searches one option takes to differ enough from the options
     * before it. Each leaves the option fewer of their Places, and the last
     * none.
     */
    readonly attempts: number;
    /** The most options one request has, the first ones among them. */
    readonly limit: number;
  };
  readonly reasons: {
    /** The most themes "why it is here" names at one stop (`RTE-9`). */
    readonly themes: number;
  };
  /** What is offered when nothing fits (`RTE-10`; ADR-0006, point 6). */
  readonly relaxations: {
    /**
     * The most shifts of the start that are tried, the nearest first, before
     * "start later or earlier" is given up.
     */
    readonly startShiftTries: number;
  };
}

/**
 * The first version, of starting values. The ceiling per kind, the weight of
 * popularity, the buffer, the length that brings a Break and the run of one
 * kind are the owner's to set on real Routes (ADR-0006, "Not verified"):
 *
 * - `scoreScale` is the square of `SCORE_SCALE`, so that the product of a
 *   weight and a score is kept whole, with no rounding at all;
 * - `popularityWeight` is a quarter of one liked theme: enough to reorder
 *   Places that fit the Party about equally, never enough to outweigh an
 *   interest;
 * - `limit` is the 150 of the decision record;
 * - `kindCeiling` is a third of the limit: a list needs three kinds to be
 *   full, and fifty Places of one kind are still more than a Route can hold;
 * - `bufferPercent` keeps a tenth of the time free — 18 minutes of three
 *   hours: uncertainty grows with the length of an Outing, so the buffer is a
 *   share of it and not a fixed time;
 * - `breaks.afterSeconds` is three hours: the Outing the decision records
 *   measure against is planned without a forced Break, anything longer gets
 *   one;
 * - `monotony.runLength` is three: three Places of one kind in a row still
 *   read as a theme, a fourth as more of the same;
 * - `search` is sized for the search of a problem at the limit to take a few
 *   tens of milliseconds on the server's engine, which leaves room for the
 *   phone's (`NFR-4`; the time on a phone is not measured yet). Twice the
 *   iterations made the Routes of generated problems of that size better by
 *   less than half a per cent of their score;
 * - `options.profiles` are three. "Classic" leans half the scale toward the
 *   most viewed Places and "unusual" half the scale away from them, so that
 *   whatever the request sets, the classic option never counts a view against
 *   a Place and the unusual one never for it. "Relaxed" keeps the setting and
 *   takes three quarters of the time: three hours asked for give a Route of
 *   two and a quarter;
 * - `options.maxSharedPercent` is a half: two options that share more than
 *   every second Place read as one Route told twice, and a town of a dozen
 *   Places has to be able to give a second option at all;
 * - `options.attempts` is three — as the first search leaves it, then with
 *   what that Route shows is allowed, then with nothing shared;
 * - `options.limit` is twelve: "another option" nine times after the first
 *   three, each of which is planned after all before it;
 * - `reasons.themes` is two: one line holds two themes, a third is a list;
 * - `relaxations.startShiftTries` is eight: each try is a plan of its own.
 */
const plannerConfig1: PlannerConfig = Object.freeze({
  id: 'planner-1',
  scoreScale: 1_000_000,
  popularityWeight: 250,
  preselection: Object.freeze({ limit: 150, kindCeiling: 50 }),
  bufferPercent: 10,
  breaks: Object.freeze({ afterSeconds: 10_800 }),
  monotony: Object.freeze({ runLength: 3 }),
  search: Object.freeze({
    iterations: 100,
    returnAfter: 20,
    maxRemoved: 3,
    maxMoves: 1000,
    coreSteps: 20_000,
  }),
  options: Object.freeze({
    profiles: Object.freeze([
      Object.freeze({ character: 'classic', unusualShift: -50, timeSharePercent: 100 }),
      Object.freeze({ character: 'unusual', unusualShift: 50, timeSharePercent: 100 }),
      Object.freeze({ character: 'relaxed', unusualShift: 0, timeSharePercent: 75 }),
    ]),
    maxSharedPercent: 50,
    attempts: 3,
    limit: 12,
  }),
  reasons: Object.freeze({ themes: 2 }),
  relaxations: Object.freeze({ startShiftTries: 8 }),
});

/** Every version of the configuration, oldest first. */
export const plannerConfigs: readonly PlannerConfig[] = Object.freeze([plannerConfig1]);

/** The configuration new Routes are planned with: the newest version. */
export const currentPlannerConfig: PlannerConfig = plannerConfig1;

/** The version with this identifier, for planning a stored Route again. */
export function plannerConfigById(id: string): PlannerConfig | undefined {
  return plannerConfigs.find((config) => config.id === id);
}

/**
 * The buffer of a request with this time budget (`RTE-5`): the configured
 * share of it, rounded up to a whole second.
 */
export function bufferSecondsOf(config: PlannerConfig, timeBudgetSeconds: number): number {
  return Math.ceil((timeBudgetSeconds * config.bufferPercent) / PERCENT);
}

/** The most the setting leans to one side, in per cent; see `score.ts`. */
export const FULL_LEAN_PERCENT = 100;

/**
 * What is wrong with a configuration, one sentence per fault; empty when it
 * can be used. The bounds keep every intermediate product of the scoring a
 * safe integer.
 */
export function plannerConfigFaults(config: PlannerConfig): string[] {
  const faults: string[] = [];
  const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 1;

  if (config.id.length === 0) faults.push('The identifier is empty.');
  if (!isCount(config.scoreScale) || config.scoreScale > SCORE_SCALE * SCORE_SCALE) {
    faults.push('The score scale is a whole number from 1 to the square of SCORE_SCALE.');
  }
  if (
    !Number.isSafeInteger(config.popularityWeight) ||
    config.popularityWeight < 0 ||
    !Number.isSafeInteger(
      config.popularityWeight * SCORE_SCALE * FULL_LEAN_PERCENT * config.scoreScale,
    )
  ) {
    faults.push('The weight of popularity is a whole number, not negative and not too large.');
  }
  if (!isCount(config.preselection.limit)) faults.push('The limit is a whole number of 1 or more.');
  if (!isCount(config.preselection.kindCeiling)) {
    faults.push('The ceiling per kind is a whole number of 1 or more.');
  }
  if (
    !Number.isSafeInteger(config.bufferPercent) ||
    config.bufferPercent < 0 ||
    config.bufferPercent > PERCENT
  ) {
    faults.push('The buffer is a whole number of per cent from 0 to 100.');
  }
  if (!isCount(config.breaks.afterSeconds)) {
    faults.push('The length that brings a Break is a whole number of seconds, 1 or more.');
  }
  if (!isCount(config.monotony.runLength)) {
    faults.push('The run of one kind is a whole number of 1 or more.');
  }
  if (!Number.isSafeInteger(config.search.iterations) || config.search.iterations < 0) {
    faults.push('The number of iterations is a whole number, not negative.');
  }
  if (!isCount(config.search.returnAfter)) {
    faults.push(
      'The iterations before a return to the best Route are a whole number of 1 or more.',
    );
  }
  if (!isCount(config.search.maxRemoved) || config.search.maxRemoved > MAX_DRAW_BOUND) {
    faults.push('A shake takes a whole number of stops, from 1 to 65 536.');
  }
  if (!isCount(config.search.maxMoves)) {
    faults.push('The moves of one improvement are a whole number of 1 or more.');
  }
  if (!isCount(config.search.coreSteps)) {
    faults.push('The steps of the exact search are a whole number of 1 or more.');
  }
  if (config.options.profiles.length === 0) {
    faults.push('There is at least one profile of an option.');
  }
  if (
    config.options.profiles.some(
      (profile) =>
        !Number.isSafeInteger(profile.unusualShift) ||
        Math.abs(profile.unusualShift) > FULL_LEAN_PERCENT,
    )
  ) {
    faults.push('A profile shifts the setting by a whole number of points from -100 to 100.');
  }
  if (
    config.options.profiles.some(
      (profile) => !isCount(profile.timeSharePercent) || profile.timeSharePercent > PERCENT,
    )
  ) {
    faults.push('A profile takes a whole number of per cent of the time, from 1 to 100.');
  }
  if (
    !Number.isSafeInteger(config.options.maxSharedPercent) ||
    config.options.maxSharedPercent < 0 ||
    config.options.maxSharedPercent >= PERCENT
  ) {
    faults.push('Two options share a whole number of per cent of their Places, from 0 to 99.');
  }
  if (!isCount(config.options.attempts)) {
    faults.push('The searches of one option are a whole number of 1 or more.');
  }
  if (!isCount(config.options.limit)) {
    faults.push('The options of one request are a whole number of 1 or more.');
  }
  if (!Number.isSafeInteger(config.reasons.themes) || config.reasons.themes < 0) {
    faults.push('The themes of one reason are a whole number, not negative.');
  }
  if (
    !Number.isSafeInteger(config.relaxations.startShiftTries) ||
    config.relaxations.startShiftTries < 0
  ) {
    faults.push('The shifts of the start that are tried are a whole number, not negative.');
  }
  return faults;
}

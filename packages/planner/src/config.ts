import { type RouteCharacter, SCORE_SCALE } from '@promenade/contracts';

/** A whole of something stated in per cent. */
const PERCENT = 100;

/**
 * The bounds of the Party's rounds: with them the weight of a member never
 * grows past what keeps the products of the scoring safe integers.
 */
const MAX_PARTY_ROUNDS = 8;
const MAX_PARTY_LEAN_PERCENT = 400;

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
 * How the planner serves the least satisfied member of a Party (`PTY-7`;
 * ADR-0006, point 4). The search weighs a Route by one number; so a Party is
 * planned in rounds, each of which leans the weights of the member the Route
 * before served least, and the best of the rounds by the Party objective of
 * `contracts` — the least satisfied member first, then the total — is kept.
 */
export interface PartyPlanning {
  /** How many rounds follow the first. */
  readonly rounds: number;
  /**
   * What a round adds to the weights of the member it leans to, in per cent
   * of their own; an option after the first starts leaning this much to the
   * member the options before it served least (§4.8, rules).
   */
  readonly leanPercent: number;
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
  /**
   * How the planner tells Places apart by popularity (ADR-0015, point 7):
   *
   * - `top-quarter` — the most viewed quarter of a request's candidates by
   *   rank, the rest as equal (`planner-1`);
   * - `known-rank` — every candidate some Source knows, by rank; a candidate
   *   no Source knows (`unknownPopularity`) stands in the middle, neither
   *   gaining nor losing by the setting.
   */
  readonly popularityRanking: 'top-quarter' | 'known-rank';
  /** What a Place is worth on a Route besides its themes and its popularity (S1.1-11). */
  readonly worth: {
    /**
     * The visit that weighs one: the worth of a Place grows with the square
     * root of its visit measured against this one, so that an hour in a
     * museum outweighs ten minutes at a monument without long visits filling
     * every Route. `null`: the worth of a Place does not depend on its visit
     * (`planner-1`).
     */
    readonly referenceVisitSeconds: number | null;
    /**
     * What a Place is worth for each member by itself, before its themes and
     * its popularity, in per cent of the score scale — of one liked theme at
     * its best. The weight of the visit and the bonus of a visit inside
     * multiply it as they multiply the themes, so the smaller it is, the less
     * a long visit to a Place nobody asked for outweighs a short one to a
     * Place the Party likes. Read only where a visit weighs
     * (`referenceVisitSeconds` is not `null`).
     */
    readonly ownPercent: number;
    /**
     * Added to the worth of a Place visited inside, in per cent, when the
     * request allows going inside; 0 adds nothing (`planner-1`).
     */
    readonly insideBonusPercent: number;
  };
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
     * What a run is made of (ADR-0006, point 3):
     *
     * - `kind` — Places of one kind in a row (`planner-1`);
     * - `category` — Places of one category in a row, a candidate without a
     *   category standing for its kind.
     */
    readonly countedOver: 'kind' | 'category';
    /**
     * The most Places of one run in a row, unless the request asks for their
     * kind (`RTE-15`).
     */
    readonly runLength: number;
    /**
     * What each Place beyond the run costs the objective for each member of
     * the Party, at `scoreScale`, weighed against the worth of the Route,
     * which is summed over the members too (ADR-0006, point 3). `null`: the
     * Places beyond the run are compared before anything else is weighed
     * (`planner-1`).
     */
    readonly penalty: number | null;
  };
  readonly stops: {
    /**
     * A Place this close to the start, in seconds of walking at normal pace,
     * is never the first stop unless it is pinned: a Route opens with a Place
     * worth starting with, not with what stands at the door. 0: no such rule
     * (`planner-1`).
     */
    readonly firstStopMinWalkSeconds: number;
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
     * True when a request that leans to the unusual takes the profiles turned
     * round: each shift the other way, and the classic and the unusual
     * character changing places. Its first option then leans the way the
     * request does, and the next the other way, and no character says what
     * its option does not do. False: every request takes the profiles as
     * they are, and the first option of a request "off the beaten path" is
     * planned in the middle (`planner-1`).
     */
    readonly followTheLean: boolean;
    /**
     * The most two options of one request share: the Places both hold, not
     * counting the pinned ones, in per cent of those of the shorter of the
     * two. An option that would share more is not offered.
     */
    readonly maxSharedPercent: number;
    /**
     * The most the first option may take of the Places the search works on,
     * not counting the pinned ones, in per cent, so that the options after it
     * have Places of their own. 100: no cap (`planner-1`).
     */
    readonly firstMaxSharePercent: number;
    /**
     * An option after the first that takes less time from the start to the
     * finish than this share of the first's, in per cent, is a stub of it and
     * is not offered. 0: every option is (`planner-1`). Its Places are not
     * counted: one long visit inside is an option of its own beside many
     * short stops.
     */
    readonly minPercentOfFirst: number;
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
  /**
   * How a Party of several members is planned (`PTY-7`; ADR-0006, points 4
   * and 5); `null`: as a Party of one, by the sum of the members' scores
   * alone (`planner-1`, `planner-2`). See `party.ts`.
   */
  readonly party: PartyPlanning | null;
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
  popularityRanking: 'top-quarter',
  worth: Object.freeze({ referenceVisitSeconds: null, ownPercent: 100, insideBonusPercent: 0 }),
  preselection: Object.freeze({ limit: 150, kindCeiling: 50 }),
  bufferPercent: 10,
  breaks: Object.freeze({ afterSeconds: 10_800 }),
  monotony: Object.freeze({ countedOver: 'kind', runLength: 3, penalty: null }),
  stops: Object.freeze({ firstStopMinWalkSeconds: 0 }),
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
    followTheLean: false,
    maxSharedPercent: 50,
    firstMaxSharePercent: 100,
    minPercentOfFirst: 0,
    attempts: 3,
    limit: 12,
  }),
  reasons: Object.freeze({ themes: 2 }),
  party: null,
  relaxations: Object.freeze({ startShiftTries: 8 }),
});

/**
 * The second version, after the owner read the ten Routes of the first city
 * at the gate of S1.1 (step S1.1-11; ADR-0006, points 3 and 5; ADR-0015,
 * point 7). Its starting values, until the owner reads the Routes again:
 *
 * - `popularityWeight` is one liked theme, so that "Which places" moves the
 *   first option, and `popularityRanking` ranks only the Places some Source
 *   knows;
 * - `worth` weighs a visit of ten minutes as one, and a Place by itself as a
 *   quarter of one liked theme for each member, its score on top; a visit
 *   inside, where the request allows it, is worth four times as much. A
 *   Place by itself was first worth a whole liked theme: on the twelve
 *   stored requests of the first city a long visit to a Place nobody asked
 *   for then outweighed a short one to a Place the Party likes — a gallery
 *   of contemporary art and a market made four hours for a person who likes
 *   nature and views, with the parks and the viewpoints within reach — and
 *   of 85 Places of the options 36 were there for a liked theme. At a
 *   quarter, 60 of 105 are, and that Route walks through two parks. A visit
 *   inside makes up for the smaller worth of a Place by itself: of the
 *   thirty districts of the named test in `outing.test.ts`, in each of which
 *   the member likes the museum's theme half the time, one option or another
 *   went inside in 21 at two and a half times as much, 28 at three and a
 *   half times, and in every one at four times — every museum of a liked
 *   theme at each value;
 * - `monotony` is counted over the category of a Place, and its penalty is
 *   half of what a Place is worth by itself, for each member and each Place
 *   beyond the run: more of the same costs, alike for a Party of one and of
 *   three, and a Place that fits much better still wins;
 * - `stops.firstStopMinWalkSeconds` is a minute: a Place at the door is no
 *   first stop unless it is pinned or nothing else fits;
 * - `options.profiles` and `options.followTheLean` make the first option the
 *   request as it leans. The classic profile of `planner-1` leaned half the
 *   scale further to the familiar, so that "Main sights" and the middle of
 *   "Which places" were both planned at the familiar end and gave the same
 *   first option, and "Off the beaten path" was planned in the middle,
 *   where popularity weighs nothing. Now the classic profile shifts nothing,
 *   the unusual one still half the scale; and a request that leans to the
 *   unusual takes them turned round, so that its first option is the
 *   unusual one, as far as it asks, and its second the classic one, in the
 *   middle. Each of the three settings gives a first option of its own, and
 *   no character says what its option does not do (the named test in
 *   `outing.test.ts`);
 * - `options.firstMaxSharePercent` leaves half of the Places to the options
 *   after the first, and `options.minPercentOfFirst` offers no option that
 *   takes less than half the time of the first. Its Places were counted
 *   too at first, and an hour in one museum beside a first option of three
 *   stops was then a stub: a request of the first city lost its second and
 *   third options to that rule.
 *
 * Every other number is that of `planner-1`.
 */
const plannerConfig2: PlannerConfig = Object.freeze({
  ...plannerConfig1,
  id: 'planner-2',
  popularityWeight: 1000,
  popularityRanking: 'known-rank',
  worth: Object.freeze({ referenceVisitSeconds: 600, ownPercent: 25, insideBonusPercent: 300 }),
  monotony: Object.freeze({ countedOver: 'category', runLength: 3, penalty: 125_000 }),
  stops: Object.freeze({ firstStopMinWalkSeconds: 60 }),
  options: Object.freeze({
    ...plannerConfig1.options,
    profiles: Object.freeze([
      Object.freeze({ character: 'classic', unusualShift: 0, timeSharePercent: 100 }),
      Object.freeze({ character: 'unusual', unusualShift: 50, timeSharePercent: 100 }),
      Object.freeze({ character: 'relaxed', unusualShift: 0, timeSharePercent: 75 }),
    ]),
    followTheLean: true,
    firstMaxSharePercent: 50,
    minPercentOfFirst: 50,
  }),
});

/**
 * The third version, for a Party of several members (S1.11-01, the parts of
 * S1.10-04 brought forward; `PTY-7`; ADR-0006, points 4 and 5). A Party of one
 * — and a Party in which fewer than two members like anything — is planned
 * exactly as `planner-2` plans it. Its starting values:
 *
 * - `party.rounds` is two: the first Route, then the Route leaning to the
 *   member it served least, then once more to whoever that one served
 *   least. Each round is a search of its own, so a Party costs three
 *   searches where a person costs one;
 * - `party.leanPercent` doubles the weights of the member a round leans to:
 *   enough to bring a Place of their theme in over one the others like a
 *   little more, never enough to outweigh what two members like.
 *
 * Every other number is that of `planner-2`.
 */
const plannerConfig3: PlannerConfig = Object.freeze({
  ...plannerConfig2,
  id: 'planner-3',
  party: Object.freeze({ rounds: 2, leanPercent: 100 }),
});

/** Every version of the configuration, oldest first. */
export const plannerConfigs: readonly PlannerConfig[] = Object.freeze([
  plannerConfig1,
  plannerConfig2,
  plannerConfig3,
]);

/** The configuration new Routes are planned with: the newest version. */
export const currentPlannerConfig: PlannerConfig = plannerConfig3;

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
  if (
    config.monotony.penalty !== null &&
    (!Number.isSafeInteger(config.monotony.penalty) || config.monotony.penalty < 0)
  ) {
    faults.push('The cost of monotony is a whole number, not negative, or null.');
  }
  if (config.worth.referenceVisitSeconds !== null && !isCount(config.worth.referenceVisitSeconds)) {
    faults.push('The visit that weighs one is a whole number of seconds, 1 or more, or null.');
  }
  if (
    !Number.isSafeInteger(config.worth.ownPercent) ||
    config.worth.ownPercent < 0 ||
    config.worth.ownPercent > PERCENT
  ) {
    faults.push('The worth of a Place by itself is a whole number of per cent, from 0 to 100.');
  }
  if (
    !Number.isSafeInteger(config.worth.insideBonusPercent) ||
    config.worth.insideBonusPercent < 0
  ) {
    faults.push('The bonus of a visit inside is a whole number of per cent, not negative.');
  }
  if (
    !Number.isSafeInteger(config.stops.firstStopMinWalkSeconds) ||
    config.stops.firstStopMinWalkSeconds < 0
  ) {
    faults.push('The walk before the first stop is a whole number of seconds, not negative.');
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
  if (
    !isCount(config.options.firstMaxSharePercent) ||
    config.options.firstMaxSharePercent > PERCENT
  ) {
    faults.push('The first option takes a whole number of per cent of the Places, from 1 to 100.');
  }
  if (
    !Number.isSafeInteger(config.options.minPercentOfFirst) ||
    config.options.minPercentOfFirst < 0 ||
    config.options.minPercentOfFirst > PERCENT
  ) {
    faults.push('An option keeps a whole number of per cent of the first, from 0 to 100.');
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
    config.party !== null &&
    (!Number.isSafeInteger(config.party.rounds) ||
      config.party.rounds < 0 ||
      config.party.rounds > MAX_PARTY_ROUNDS ||
      !isCount(config.party.leanPercent) ||
      config.party.leanPercent > MAX_PARTY_LEAN_PERCENT)
  ) {
    faults.push(
      'A Party is planned in a whole number of rounds from 0 to 8, each leaning a whole number of per cent from 1 to 400.',
    );
  }
  if (
    !Number.isSafeInteger(config.relaxations.startShiftTries) ||
    config.relaxations.startShiftTries < 0
  ) {
    faults.push('The shifts of the start that are tried are a whole number, not negative.');
  }
  return faults;
}

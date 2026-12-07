import { type RequestMember, SCORE_SCALE } from '@promenade/contracts';

/**
 * The numbers the planning module turns a Route request into a planning
 * problem with. None is in a request, none is in the planner's configuration,
 * and every one of them changes the Routes a request gets — so they are
 * named here, in one place, and bound as a provider that a deployment or a
 * test can replace.
 *
 * All are starting values, for the owner to set on real Routes.
 */
export interface PlanningSettings {
  /**
   * How far from the nearest street a start or a finish may lie and still be
   * of the city, in metres. A point farther than this from every node of the
   * city's graph is answered with `planning.outside-any-city`.
   */
  readonly snapLimitMeters: number;
  /**
   * The weight of a theme a member likes and of one they dislike, in the
   * fixed point of `SCORE_SCALE` (ADR-0015, point 3). A neutral theme has no
   * weight.
   */
  readonly themeWeights: { readonly like: number; readonly dislike: number };
  /**
   * The pace of a member in per cent of the time a walk or a visit takes at
   * normal pace (`PRF-4`): more is slower.
   */
  readonly pacePercents: Readonly<Record<RequestMember['pace'], number>>;
  /** Where a Break can be taken, and how long it is. */
  readonly breaks: {
    /**
     * The kinds of Place a Break can be taken at: a Place of one of them in
     * the city version is a Break option of every request it can be reached
     * in, open when the Place is. Empty for "no Break is ever planned".
     *
     * A Venue no Curator selected is in the version as a Break option only
     * (`breakOnly`; S1.1-10): it is never a stop, so with `venue` left out
     * of this list it is offered for nothing.
     */
    readonly kindIds: readonly string[];
    /** The length of a Break, in seconds. Pace does not change it. */
    readonly seconds: number;
    /**
     * A Party in which a member likes this theme gets a Break on an Outing of
     * at least `fromSeconds`, asked for or not, wherever a Break option is
     * within reach (S1.1-11). A Venue is a Break option only (`PLC-6`): this
     * is how a person who likes food gets one. `null` for no such Break.
     *
     * Absent from the settings stored with a request planned before S1.1-11,
     * which had no such Break.
     */
    readonly forTheme?: { readonly themeId: string; readonly fromSeconds: number } | null;
  };
  /**
   * How many times a request is planned again because another version of the
   * city was published while it was being planned (`RTE-12`). One more is
   * answered with `server.busy`.
   */
  readonly plansPerRequest: number;
  /**
   * How many spare Places a Route offered carries for each of its Places, for
   * "replace with similar" with no network (`EDT-4`; ADR-0009, point 5, as
   * amended): the most similar that keep the Route feasible. Absent from the
   * settings stored with a request planned before S1.2-02, which carried none.
   */
  readonly sparesPerStop?: number;
}

/**
 * - `snapLimitMeters` is half a kilometre: farther from every street than
 *   that is a lake, an airfield or another town.
 * - `themeWeights` are the whole scale either way: a liked theme counts a
 *   Place that fits it fully as one, a disliked theme as minus one.
 * - `pacePercents`: a relaxed Party takes a quarter longer, a brisk one a
 *   fifth less.
 * - `breaks`: a Break is taken where a Venue is, and lasts half an hour; a
 *   Party in which someone likes food gets one on an Outing of an hour and a
 *   half or more — the owner's decision of 4 December 2026.
 * - `plansPerRequest` is three.
 * - `sparesPerStop` is three: "replace with similar" offers a choice, and a
 *   Route of ten Places carries thirty spare ones at most.
 */
export const defaultPlanningSettings: PlanningSettings = {
  snapLimitMeters: 500,
  themeWeights: { like: SCORE_SCALE, dislike: -SCORE_SCALE },
  pacePercents: { relaxed: 125, normal: 100, brisk: 80 },
  breaks: {
    kindIds: ['venue'],
    seconds: 1800,
    forTheme: { themeId: 'food', fromSeconds: 90 * 60 },
  },
  plansPerRequest: 3,
  sparesPerStop: 3,
};

export const PLANNING_SETTINGS = Symbol('PlanningSettings');

/** The clock of the planning module: whole seconds since the Unix epoch. Tests bind one they set. */
export type PlanningClock = () => number;

export const PLANNING_CLOCK = Symbol('PlanningClock');

export const systemClock: PlanningClock = () => Math.floor(Date.now() / 1000);

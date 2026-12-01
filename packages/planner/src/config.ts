import { SCORE_SCALE } from '@promenade/contracts';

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
}

/**
 * The first version, of starting values. The ceiling per kind and the weight
 * of popularity are the owner's to set on real Routes (ADR-0006, "Not
 * verified"):
 *
 * - `scoreScale` is the square of `SCORE_SCALE`, so that the product of a
 *   weight and a score is kept whole, with no rounding at all;
 * - `popularityWeight` is a quarter of one liked theme: enough to reorder
 *   Places that fit the Party about equally, never enough to outweigh an
 *   interest;
 * - `limit` is the 150 of the decision record;
 * - `kindCeiling` is a third of the limit: a list needs three kinds to be
 *   full, and fifty Places of one kind are still more than a Route can hold.
 */
const plannerConfig1: PlannerConfig = Object.freeze({
  id: 'planner-1',
  scoreScale: 1_000_000,
  popularityWeight: 250,
  preselection: Object.freeze({ limit: 150, kindCeiling: 50 }),
});

/** Every version of the configuration, oldest first. */
export const plannerConfigs: readonly PlannerConfig[] = Object.freeze([plannerConfig1]);

/** The configuration new Routes are planned with: the newest version. */
export const currentPlannerConfig: PlannerConfig = plannerConfig1;

/** The version with this identifier, for planning a stored Route again. */
export function plannerConfigById(id: string): PlannerConfig | undefined {
  return plannerConfigs.find((config) => config.id === id);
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
  return faults;
}

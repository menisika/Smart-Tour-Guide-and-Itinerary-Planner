import { z } from 'zod';

const keys = z.array(z.string().min(1));

/**
 * What the base must make of a town loaded from a seed, by the keys of its
 * `places.json` — the file `expected.json` beside the seed of the fixed town
 * (`apps/api/fixtures/small-fixed-city`). It is data for tests: the tests of
 * the seed derive it again from the seed alone, and the suite that runs
 * against a real database compares the base with it.
 */
export const townExpectationsSchema = z.strictObject({
  about: z.string(),
  /** The parent Territory of each nested Place; a Place that is not listed has none. */
  parents: z.record(z.string().min(1), z.string().min(1)),
  /** The Territories with no known Entrance: flagged for the Curator. */
  territoriesWithoutEntrance: keys,
  /** The nested Places marked manual: not outdoors, so no stops (specification §3.2). */
  nestedPlacesRejectedAsStops: keys,
  hours: z.strictObject({
    /** The Places whose own opening hours are known; those of every other Place are unknown. */
    known: keys,
    /** The Places whose hours are unknown and that are visited inside (`RTE-13`). */
    warnsOfUnknownHours: keys,
  }),
});
export type TownExpectations = z.infer<typeof townExpectationsSchema>;

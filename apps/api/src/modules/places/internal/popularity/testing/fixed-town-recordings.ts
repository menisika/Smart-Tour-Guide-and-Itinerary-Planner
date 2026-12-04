import { join } from 'node:path';

import type { PopularityPlace } from '../popularity-source.ts';
import { readSeed } from '../../seed/seed-files.ts';
import { placeOf } from './in-memory-popularity-places.ts';

/** The folder of the fixed town's seed: `apps/api/fixtures/small-fixed-city/seed`. */
export const FIXED_TOWN_SEED_DIR = join(
  import.meta.dirname,
  '../../../../../../fixtures/small-fixed-city/seed',
);

/**
 * The Places of the fixed town as a run of popularity reads them from a base
 * its seed was loaded into: the base issues the identifiers, here the numbers
 * from 101 in the order of the seed, so that no identifier is a key. Areas are
 * left out: no Source of the starting configuration covers by area.
 */
export async function fixedTownPlaces(): Promise<{
  readonly cityId: string;
  readonly places: readonly PopularityPlace[];
  /** The identifier issued for each key. */
  readonly idOf: (key: string) => string;
}> {
  const seed = await readSeed(FIXED_TOWN_SEED_DIR);
  const ids = new Map(seed.places.map((place, index) => [place.key, String(101 + index)]));
  const idOf = (key: string): string => {
    const placeId = ids.get(key);
    if (placeId === undefined) throw new Error(`The fixed town has no Place "${key}".`);
    return placeId;
  };
  return {
    cityId: seed.cities[0]?.cityId ?? '',
    places: seed.places.map((place) =>
      placeOf(idOf(place.key), {
        kindId: place.kindId,
        tags: place.tags,
        location: place.location,
        names: place.names.map((name) => name.name),
      }),
    ),
    idOf,
  };
}

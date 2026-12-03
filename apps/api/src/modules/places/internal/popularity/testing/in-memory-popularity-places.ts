import type { PopularityPlaces } from '../popularity-places.ts';
import {
  type PopularityCityName,
  type PopularityPlace,
  wikidataItemOf,
} from '../popularity-source.ts';

/** The Places of invented cities, as a run of popularity reads them from the base. */
export class InMemoryPopularityPlaces implements PopularityPlaces {
  private readonly cities = new Map<
    string,
    { places: readonly PopularityPlace[]; names: readonly PopularityCityName[] }
  >();

  /** Sets the Places and the names of a city. */
  set(
    cityId: string,
    places: readonly PopularityPlace[],
    names: readonly PopularityCityName[] = [],
  ): this {
    this.cities.set(cityId, { places, names });
    return this;
  }

  placesOf(cityId: string): Promise<readonly PopularityPlace[]> {
    return Promise.resolve(this.cities.get(cityId)?.places ?? []);
  }

  namesOf(cityId: string): Promise<readonly PopularityCityName[]> {
    return Promise.resolve(this.cities.get(cityId)?.names ?? []);
  }
}

/** A Place of an invented city: a sight at the origin of the globe unless said otherwise. */
export function placeOf(
  placeId: string,
  rest: Partial<Omit<PopularityPlace, 'placeId' | 'wikidataItem'>> = {},
): PopularityPlace {
  const tags = rest.tags ?? {};
  return {
    placeId,
    kindId: rest.kindId ?? 'sight',
    areaIds: rest.areaIds ?? [],
    wikidataItem: wikidataItemOf(tags),
    tags,
    location: rest.location ?? { latitude: 0, longitude: 0 },
    names: rest.names ?? [],
  };
}

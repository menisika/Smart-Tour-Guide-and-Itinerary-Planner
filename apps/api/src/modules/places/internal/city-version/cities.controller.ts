import { Controller, Inject } from '@nestjs/common';
import {
  citiesEndpoint,
  type CityList,
  type CityMapAddress,
  cityMapEndpoint,
  type NearbyPlaces,
  placesNearEndpoint,
} from '@promenade/contracts';

import { ApiError, Contract, Input, type InputOf } from '../../../../platform/http/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import { CityVersionRegister } from './city-version-register.ts';
import { placesNear } from './nearby-places.ts';
import { PublishedCities } from './published-cities.ts';

/**
 * What a client reads of a published city (S1.1-06): the cities with their
 * areas, where the map of a city is, and the Places near a point. None of the
 * three needs a token — the base of Places is public data — and each is
 * bound to its definition in `contracts`.
 *
 * Everything about a city comes from its published version, never from the
 * live tables: a client and the planner read the same Places (ADR-0010,
 * point 4).
 */
@Controller()
export class CitiesController {
  constructor(
    @Inject(CityVersionRegister)
    private readonly register: Pick<CityVersionRegister, 'knowsCity' | 'listCities'>,
    @Inject(PublishedCities)
    private readonly published: Pick<PublishedCities, 'manifest' | 'places'>,
    @Inject(OBJECT_STORE) private readonly files: Pick<ObjectStore, 'publicLink'>,
  ) {}

  @Contract(citiesEndpoint)
  async cities(): Promise<CityList> {
    return { cities: [...(await this.register.listCities())] };
  }

  @Contract(cityMapEndpoint)
  async cityMap(@Input() input: InputOf<typeof cityMapEndpoint>): Promise<CityMapAddress> {
    const { cityId } = input.params;
    const manifest = (await this.published.manifest(cityId)) ?? (await this.refuse(cityId));

    return {
      cityId: manifest.cityId,
      versionId: manifest.versionId,
      // The archive lies in the public bucket and is read from there by range
      // requests: there is no tile server (ADR-0008, point 3).
      archiveUrl: this.files.publicLink(manifest.map.archive.key),
      attribution: manifest.map.attribution,
    };
  }

  @Contract(placesNearEndpoint)
  async placesNear(@Input() input: InputOf<typeof placesNearEndpoint>): Promise<NearbyPlaces> {
    const { cityId } = input.params;
    const { point, radiusMeters, limit } = input.body;
    const published = (await this.published.places(cityId)) ?? (await this.refuse(cityId));

    return {
      cityId: published.manifest.cityId,
      versionId: published.manifest.versionId,
      places: placesNear(published.places, point, radiusMeters, limit),
    };
  }

  /** The city has no published version: because the base holds no such city, or none was built yet. */
  private async refuse(cityId: string): Promise<never> {
    if (await this.register.knowsCity(cityId)) {
      throw new ApiError(
        'places.city-not-published',
        'The city has no published version of its data yet.',
      );
    }
    throw new ApiError('places.city-unknown', 'The base holds no city with this identifier.');
  }
}

import { Inject, Injectable } from '@nestjs/common';

import type { CityVersionRef, PlacesApi, PublishedCity, TravelMode } from '../places.api.ts';
import { PublishedCities } from './city-version/published-cities.ts';

/**
 * What the other modules read of the places module: the published version of
 * a city (ADR-0010, point 4). Planning reads a version, never the live tables
 * of the base — and names the version it read, which is part of what makes a
 * Route reproducible (`NFR-2`).
 */
@Injectable()
export class PlacesService implements PlacesApi {
  constructor(
    @Inject(PublishedCities)
    private readonly published: Pick<PublishedCities, 'manifest' | 'city' | 'version'>,
  ) {}

  async publishedCityVersion(cityId: string): Promise<CityVersionRef | null> {
    const manifest = await this.published.manifest(cityId);

    return manifest === null ? null : { cityId: manifest.cityId, versionId: manifest.versionId };
  }

  publishedCity(cityId: string, travelMode: TravelMode): Promise<PublishedCity | null> {
    return this.published.city(cityId, travelMode);
  }

  cityVersion(
    cityId: string,
    versionId: string,
    travelMode: TravelMode,
  ): Promise<PublishedCity | null> {
    return this.published.version(cityId, versionId, travelMode);
  }

  async cityTimeZone(cityId: string): Promise<string | null> {
    return (await this.published.manifest(cityId))?.timeZone ?? null;
  }
}

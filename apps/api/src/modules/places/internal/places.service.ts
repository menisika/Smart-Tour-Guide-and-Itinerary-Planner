import { Injectable } from '@nestjs/common';

import type { CityVersionRef, PlacesApi, PublishedCity } from '../places.api.ts';

@Injectable()
export class PlacesService implements PlacesApi {
  /** PLACEHOLDER: no city version has been published yet (S1.1-06 replaces both answers). */
  publishedCityVersion(_cityId: string): Promise<CityVersionRef | null> {
    return Promise.resolve(null);
  }

  publishedCity(): Promise<PublishedCity | null> {
    return Promise.resolve(null);
  }
}

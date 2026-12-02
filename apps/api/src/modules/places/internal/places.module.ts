import { Module } from '@nestjs/common';

import { PLACES_API } from '../places.api.ts';
import { PlacesBase } from './base/places-base.ts';
import { PlacesService } from './places.service.ts';

/**
 * Offers the module to the others as `PLACES_API` only; the service class and
 * the tables of the base (`PlacesBase`) stay inside.
 */
@Module({
  providers: [PlacesBase, PlacesService, { provide: PLACES_API, useExisting: PlacesService }],
  exports: [PLACES_API],
})
export class PlacesModule {}

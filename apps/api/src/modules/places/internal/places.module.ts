import { Module } from '@nestjs/common';

import { HOURS_API, PLACES_API, SEED_API, TERRITORIES_API } from '../places.api.ts';
import { PlacesBase } from './base/places-base.ts';
import { HoursService } from './hours/hours.service.ts';
import { PlacesService } from './places.service.ts';
import { SeedLoader } from './seed/seed-loader.ts';
import { Territories } from './territories/territories.ts';

/**
 * Offers the module to the others through its interfaces only — `PLACES_API`,
 * and the three parts of the base behind `TERRITORIES_API`, `HOURS_API` and
 * `SEED_API`; the classes and the tables of the base (`PlacesBase`) stay
 * inside.
 */
@Module({
  providers: [
    PlacesBase,
    PlacesService,
    { provide: PLACES_API, useExisting: PlacesService },
    Territories,
    { provide: TERRITORIES_API, useExisting: Territories },
    HoursService,
    { provide: HOURS_API, useExisting: HoursService },
    SeedLoader,
    { provide: SEED_API, useExisting: SeedLoader },
  ],
  exports: [PLACES_API, TERRITORIES_API, HOURS_API, SEED_API],
})
export class PlacesModule {}

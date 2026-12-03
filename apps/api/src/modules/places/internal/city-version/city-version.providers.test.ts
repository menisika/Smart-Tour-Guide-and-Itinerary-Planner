import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE } from '../../../../ports/object-store/index.ts';
import { InMemoryObjectStore } from '../../../../ports/object-store/testing/in-memory-object-store.ts';
import { HOURS_API, PLACES_API, type PlacesApi, TERRITORIES_API } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { CITY_MAP_CUTTER, CITY_NETWORK_BUILDER } from '../city-build/city-build.api.ts';
import { HoursService } from '../hours/hours.service.ts';
import { PlacesService } from '../places.service.ts';
import { POPULARITY_API } from '../popularity/popularity.api.ts';
import { FixedPopularity } from '../popularity/testing/fixed-popularity.ts';
import { SOURCE_SNAPSHOTS } from '../sources/source-snapshots.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { Territories } from '../territories/territories.ts';
import { CitiesController } from './cities.controller.ts';
import { CITY_BUILD_API, CityBuild, type CityBuildApi } from './city-build.ts';
import {
  cityVersionControllers,
  cityVersionExports,
  cityVersionProviders,
} from './city-version.providers.ts';
import { mapCutterDouble, networkBuilderDouble } from './testing/builders-double.ts';

/**
 * The places module as it is bound once the published city versions are part
 * of it: what `places.module.ts` binds today, the two lists of
 * `city-version.providers.ts`, the two builders of the other parts of the
 * build, and the popularity and the snapshots of Sources it reads. Nothing is asked of the database — the test is that the framework
 * finds everything each class needs.
 */
describe('the bindings of the published city versions', () => {
  it('give the build, the reader behind PlacesApi and the endpoints everything they ask for', async () => {
    const files = new InMemoryObjectStore();
    const moduleRef = await Test.createTestingModule({
      controllers: cityVersionControllers,
      providers: [
        // Global in the application: the database and the object store.
        { provide: Database, useValue: {} },
        { provide: UnitOfWork, useValue: {} },
        { provide: OBJECT_STORE, useValue: files },
        // What the module binds already.
        PlacesBase,
        PlacesService,
        { provide: PLACES_API, useExisting: PlacesService },
        Territories,
        { provide: TERRITORIES_API, useExisting: Territories },
        HoursService,
        { provide: HOURS_API, useExisting: HoursService },
        // What this part adds, and the two builders it calls.
        ...cityVersionProviders,
        { provide: CITY_NETWORK_BUILDER, useValue: networkBuilderDouble(files) },
        { provide: CITY_MAP_CUTTER, useValue: mapCutterDouble(files) },
        // What the build reads besides the base (S1.1-10), bound by their own parts.
        { provide: POPULARITY_API, useValue: new FixedPopularity() },
        {
          provide: SOURCE_SNAPSHOTS,
          useValue: new InMemorySourceSnapshots('/nonexistent/cache-of-snapshots'),
        },
      ],
    }).compile();

    expect(moduleRef.get(CityBuild)).toBeInstanceOf(CityBuild);
    // The build as code outside the module asks for it is that same build.
    expect(cityVersionExports).toEqual([CITY_BUILD_API]);
    expect(moduleRef.get<CityBuildApi>(CITY_BUILD_API)).toBe(moduleRef.get(CityBuild));
    expect(moduleRef.get<PlacesApi>(PLACES_API)).toBeInstanceOf(PlacesService);
    expect(moduleRef.get(CitiesController)).toBeInstanceOf(CitiesController);

    await moduleRef.close();
  });
});

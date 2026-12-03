import type { Provider, Type } from '@nestjs/common';

import { CitiesController } from './cities.controller.ts';
import {
  CITY_BUILD_API,
  CITY_BUILD_SETTINGS,
  CityBuild,
  defaultCityBuildSettings,
} from './city-build.ts';
import { CityVersionBlobs } from './city-version-blobs.ts';
import { CityVersionRegister } from './city-version-register.ts';
import { PublishedCities } from './published-cities.ts';

/**
 * What the published city versions add to the places module, for
 * `places.module.ts` to spread into its own lists. `PlacesService` reads the
 * published version through `PublishedCities`, so the module cannot start
 * without these.
 *
 * Four bindings are not here, because they belong to other parts of the
 * module: `CITY_NETWORK_BUILDER` and `CITY_MAP_CUTTER`
 * (`city-build/city-build.api.ts`), which `CityBuild` calls, and
 * `POPULARITY_API` (`popularity/popularity.api.ts`) and `SOURCE_SNAPSHOTS`
 * (`sources/source-snapshots.ts`), which it reads (S1.1-10). The base of
 * Places, the tree of Territories and the hours are bound by the module
 * already; the database and the object store are global.
 */
export const cityVersionProviders: Provider[] = [
  CityVersionRegister,
  CityVersionBlobs,
  PublishedCities,
  CityBuild,
  { provide: CITY_BUILD_API, useExisting: CityBuild },
  { provide: CITY_BUILD_SETTINGS, useValue: defaultCityBuildSettings },
];

/**
 * What of these the module offers to code outside it, for the `exports` of
 * `places.module.ts`: the build, which the job `city-build` asks for.
 */
export const cityVersionExports = [CITY_BUILD_API];

/** The public endpoints of a published city (`contracts`: `citiesEndpoint` and the two after it). */
export const cityVersionControllers: Type[] = [CitiesController];

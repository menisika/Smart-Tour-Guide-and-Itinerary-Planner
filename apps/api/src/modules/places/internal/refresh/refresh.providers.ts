import type { Provider } from '@nestjs/common';

import { Database } from '../../../../platform/database/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import { CITY_REFRESH_API } from '../../places.api.ts';
import { CityBuild } from '../city-version/city-build.ts';
import { CityVersionBlobs } from '../city-version/city-version-blobs.ts';
import { CityVersionRegister } from '../city-version/city-version-register.ts';
import { CityRefresh } from './city-refresh.service.ts';
import { VersionRetention } from './version-retention.ts';

/**
 * What the daily refresh of the cities adds to the places module, for
 * `places.module.ts` to spread (S1.3-07). Building it starts nothing: the
 * refresh runs when its job asks for it.
 */
export const refreshProviders: Provider[] = [
  {
    provide: CITY_REFRESH_API,
    inject: [CityBuild, CityVersionRegister, CityVersionBlobs, Database, OBJECT_STORE],
    useFactory: (
      build: CityBuild,
      register: CityVersionRegister,
      blobs: CityVersionBlobs,
      database: Database,
      files: ObjectStore,
    ) =>
      new CityRefresh({
        build,
        register,
        blobs,
        retention: new VersionRetention(database, files),
      }),
  },
];

/** What of these the module offers outside it: the refresh, which its job runs. */
export const refreshExports = [CITY_REFRESH_API];

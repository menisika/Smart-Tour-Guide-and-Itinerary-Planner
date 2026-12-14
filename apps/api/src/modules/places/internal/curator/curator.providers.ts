import type { Provider } from '@nestjs/common';

import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { CURATOR_API, KEY_PLACES_API } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { CuratorService } from './curator.service.ts';
import { KeyPlaces } from './key-places.ts';

/** What the Curator's work adds to the places module (S1.3-05), for `places.module.ts` to spread. */
export const curatorProviders: Provider[] = [
  CuratorService,
  { provide: CURATOR_API, useExisting: CuratorService },
  {
    provide: KEY_PLACES_API,
    inject: [PlacesBase, Database, UnitOfWork],
    useFactory: (base: PlacesBase, database: Database, unitOfWork: UnitOfWork) =>
      new KeyPlaces(base, database, unitOfWork),
  },
];

export const curatorExports = [CURATOR_API, KEY_PLACES_API];

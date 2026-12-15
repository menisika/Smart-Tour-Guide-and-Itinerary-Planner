import type { Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import {
  DEMO_AREAS_API,
  PLACE_CARDS_API,
  PLACE_PHOTOS_API,
  type PlacePhotosApi,
} from '../../places.api.ts';
import type { SourceFetch } from '../sources/source-client.ts';
import { SOURCES_FETCH } from '../sources/sources.providers.ts';
import { DemoAreaFiles } from './demo-area-files.ts';
import { PlaceCards } from './place-cards.ts';
import { SqlPhotoStore } from './photo-store.ts';
import { PlacePhotos } from './place-photos.service.ts';

/** What the photographs of Places and the demo areas add to the places module (S1.11-01). */
export const photosProviders: Provider[] = [
  {
    provide: PLACE_PHOTOS_API,
    inject: [Database, UnitOfWork, OBJECT_STORE, SOURCES_FETCH, APP_CONFIG],
    useFactory: (
      database: Database,
      unitOfWork: UnitOfWork,
      files: ObjectStore,
      network: SourceFetch,
      config: AppConfig,
    ) =>
      new PlacePhotos({
        database,
        store: new SqlPhotoStore(database, unitOfWork),
        files,
        network,
        userAgent: config.cityData.sourcesUserAgent,
      }),
  },
  {
    provide: PLACE_CARDS_API,
    inject: [Database, PLACE_PHOTOS_API, SOURCES_FETCH, APP_CONFIG],
    useFactory: (
      database: Database,
      photos: PlacePhotosApi,
      network: SourceFetch,
      config: AppConfig,
    ) =>
      new PlaceCards({
        database,
        photos,
        network,
        userAgent: config.cityData.sourcesUserAgent,
      }),
  },
  { provide: DEMO_AREAS_API, useValue: new DemoAreaFiles() },
];

export const photosExports = [PLACE_PHOTOS_API, PLACE_CARDS_API, DEMO_AREAS_API];

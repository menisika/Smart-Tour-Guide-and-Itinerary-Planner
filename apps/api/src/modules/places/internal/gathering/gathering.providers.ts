import type { Provider } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../../ports/object-store/index.ts';
import { NOTIFICATIONS_API, type NotificationsApi } from '../../../notifications/index.ts';
import { PLACE_CHANGES_API, TERRITORIES_API, type TerritoriesApi } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { PlaceChangesService } from '../changes/place-changes.service.ts';
import type { ExtractDatabaseSettings } from '../sources/extract-database.ts';
import type { SnapshotCache } from '../sources/snapshot-cache.ts';
import { SNAPSHOT_RETENTION, type SnapshotRetention } from '../sources/snapshot-retention.ts';
import type { SourceFetch } from '../sources/source-client.ts';
import { SOURCE_LEDGER, type SourceLedger } from '../sources/source-ledger.ts';
import {
  EXTRACT_DATABASE_SETTINGS,
  SNAPSHOT_CACHE,
  SOURCES_FETCH,
} from '../sources/sources.providers.ts';
import {
  WIKIDATA_SOURCE_INTERFACES,
  type WikidataInterfaces,
} from '../sources/wikidata/wikidata-connector.ts';
import { HeldRunStore } from './held-runs.ts';
import { PLACES_GATHERING_API, PlacesGatheringService } from './places-gathering.service.ts';
import { SqlGatheringStore } from './sql-gathering-store.ts';

/**
 * What the change records and the gathering add to the places module, for
 * `places.module.ts` to spread into its providers (S1.3-04). Building them
 * starts nothing: a gathering runs only when a job asks for one.
 */
export const gatheringProviders: Provider[] = [
  PlaceChangesService,
  { provide: PLACE_CHANGES_API, useExisting: PlaceChangesService },
  {
    provide: PLACES_GATHERING_API,
    inject: [
      APP_CONFIG,
      Database,
      OBJECT_STORE,
      SNAPSHOT_CACHE,
      SOURCE_LEDGER,
      SNAPSHOT_RETENTION,
      EXTRACT_DATABASE_SETTINGS,
      UnitOfWork,
      TERRITORIES_API,
      WIKIDATA_SOURCE_INTERFACES,
      SOURCES_FETCH,
      PlacesBase,
      NOTIFICATIONS_API,
    ],
    useFactory: (
      config: AppConfig,
      database: Database,
      objects: ObjectStore,
      cache: SnapshotCache,
      ledger: SourceLedger,
      retention: SnapshotRetention,
      extractDatabase: () => Promise<ExtractDatabaseSettings>,
      unitOfWork: UnitOfWork,
      territories: TerritoriesApi,
      wikidataInterfaces: WikidataInterfaces,
      network: SourceFetch,
      base: PlacesBase,
      notifications: NotificationsApi,
    ) =>
      new PlacesGatheringService({
        database,
        objects,
        cache,
        ledger,
        retention,
        extractDatabase,
        unitOfWork,
        territories,
        wikidataInterfaces,
        network,
        userAgent: config.cityData.sourcesUserAgent,
        base,
        store: new SqlGatheringStore(database),
        holds: new HeldRunStore(database),
        notifications,
      }),
  },
];

/** What of these the module offers to code outside it. */
export const gatheringExports = [PLACE_CHANGES_API, PLACES_GATHERING_API];

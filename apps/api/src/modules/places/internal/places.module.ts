import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../platform/config/app-config.ts';
import { ObjectStoreModule } from '../../../ports/object-store/index.ts';
import { WebPagesModule } from '../../../ports/web-pages/index.ts';
import { WorkflowsModule } from '../../../platform/workflows/index.ts';
import { NotificationsModule } from '../../notifications/index.ts';
import { HOURS_API, PLACES_API, SEED_API, TERRITORIES_API } from '../places.api.ts';
import { PlacesBase } from './base/places-base.ts';
import { CITY_NETWORK_BUILDER } from './city-build/city-build.api.ts';
import { PedestrianNetworkBuilder } from './city-build/graph/pedestrian-network-builder.ts';
import { StreetExtractFile } from './city-build/graph/street-extract-file.ts';
import type { StreetExtractSource } from './city-build/graph/street-extract.ts';
import { CITY_MAP_SETTINGS, cityMapSettings } from './city-build/map/map-settings.ts';
import { cityMapProviders } from './city-build/map/map.providers.ts';
import {
  cityVersionControllers,
  cityVersionExports,
  cityVersionProviders,
} from './city-version/city-version.providers.ts';
import { curatorExports, curatorProviders } from './curator/curator.providers.ts';
import { freshnessExports, freshnessProviders } from './freshness/freshness.providers.ts';
import { gatheringExports, gatheringProviders } from './gathering/gathering.providers.ts';
import { HoursService } from './hours/hours.service.ts';
import { photosExports, photosProviders } from './photos/photos.providers.ts';
import { PlacesService } from './places.service.ts';
import { popularityExports, popularityProviders } from './popularity/popularity.providers.ts';
import { queueExports, queueProviders } from './queue/queue.providers.ts';
import { refreshExports, refreshProviders } from './refresh/refresh.providers.ts';
import { websitesExports, websitesProviders } from './websites/websites.providers.ts';
import { SeedLoader } from './seed/seed-loader.ts';
import { sourcesTabExports, sourcesTabProviders } from './sources-tab/sources-tab.providers.ts';
import {
  extractStreetsProvider,
  sourcesExports,
  sourcesProviders,
} from './sources/sources.providers.ts';
import { Territories } from './territories/territories.ts';

/** The build of a network was asked for, and the configuration names no streets to read. */
export class StreetsSourceNotConfiguredError extends Error {
  constructor() {
    super(
      'CITY_STREETS_SOURCE is not set: the build of a city version reads the streets of the city from the file it names.',
    );
    this.name = 'StreetsSourceNotConfiguredError';
  }
}

/**
 * Offers the module to the others through its interfaces only — `PLACES_API`,
 * the three parts of the base behind `TERRITORIES_API`, `HOURS_API` and
 * `SEED_API`, the build of a city version behind `CITY_BUILD_API`, the city
 * made from its extract behind `CITY_FROM_EXTRACT`, its popularity behind
 * `POPULARITY_API`, the Curator's work behind `CURATOR_API` and
 * `KEY_PLACES_API`, and the photographs of Places and the demo areas behind
 * `PLACE_PHOTOS_API` and `DEMO_AREAS_API`; the classes and the tables of the
 * base (`PlacesBase`) stay inside.
 *
 * The build reads two things the configuration names — the streets and the
 * source of the map. The API serves without either; a build without the one
 * it needs fails when it is asked for, and says which variable is missing.
 */
@Module({
  // A run held for a Curator writes its alert to the notification outbox (ADR-0031, point 12).
  // The website Freshness Check reads pages through its port, and runs as a
  // durable workflow of the worker (S1.3-08).
  imports: [ObjectStoreModule, NotificationsModule, WebPagesModule, WorkflowsModule],
  controllers: cityVersionControllers,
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
    // The streets of the extract a city records; for a city that records none — the
    // fixed town — the file the configuration names.
    extractStreetsProvider((config: AppConfig): StreetExtractSource => {
      const path = config.cityData.streetsSource;
      return path === null
        ? {
            streetsOf: () => Promise.reject(new StreetsSourceNotConfiguredError()),
            identityOf: () => Promise.reject(new StreetsSourceNotConfiguredError()),
          }
        : new StreetExtractFile(path);
    }),
    PedestrianNetworkBuilder,
    { provide: CITY_NETWORK_BUILDER, useExisting: PedestrianNetworkBuilder },
    {
      provide: CITY_MAP_SETTINGS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        cityMapSettings({
          source: config.cityData.mapSource,
          tool: config.cityData.mapTool ?? undefined,
        }),
    },
    ...cityMapProviders,
    ...cityVersionProviders,
    ...sourcesProviders,
    ...popularityProviders,
    ...gatheringProviders,
    ...curatorProviders,
    ...freshnessProviders,
    ...queueProviders,
    ...refreshProviders,
    ...photosProviders,
    ...sourcesTabProviders,
    ...websitesProviders,
  ],
  exports: [
    PLACES_API,
    TERRITORIES_API,
    HOURS_API,
    SEED_API,
    ...cityVersionExports,
    ...sourcesExports,
    ...popularityExports,
    ...gatheringExports,
    ...curatorExports,
    ...freshnessExports,
    ...queueExports,
    ...refreshExports,
    ...photosExports,
    ...sourcesTabExports,
    ...websitesExports,
  ],
})
export class PlacesModule {}

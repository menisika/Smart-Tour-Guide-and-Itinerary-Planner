/** The public interface of the places module. Other code imports this file only. */
export { PlacesModule } from './internal/places.module.ts';
export {
  PLACES_API,
  type AccessRules,
  type Area,
  type Boundary,
  type City,
  type CityVersionRef,
  type Entrance,
  type GeoPoint,
  type HoursConfidence,
  type ParkingPoint,
  type Place,
  type PlaceExperience,
  type PlaceKind,
  type PlaceKindRole,
  type PlaceName,
  type PlaceNameOrigin,
  type PlacesApi,
  type PlaceStatus,
  type PlaceThemeScore,
  type Price,
  type Region,
  type TravelMode,
} from './places.api.ts';
export {
  CITY_BUILD_API,
  NoPublishedVersionError,
  type CityBuildApi,
  type CityBuildReport,
  type CityBuildRequest,
} from './internal/city-version/city-build.ts';
export { cityMeasureLines, type CityMeasures } from './internal/city-version/city-measures.ts';
export {
  POPULARITY_API,
  type PopularityApi,
  type PopularityRunReport,
} from './internal/popularity/popularity.api.ts';
export {
  CITY_FROM_EXTRACT,
  type CityFromExtractApi,
} from './internal/sources/city-from-extract.ts';
export {
  PLACES_GATHERING_API,
  type CuratorDecisionsReport,
  type GatherRequest,
  type PlacesGatheringApi,
} from './internal/gathering/places-gathering.service.ts';
export type { GatheringReport } from './internal/gathering/places-gathering.ts';
export type { DoubtfulMatch } from './internal/gathering/sql-gathering-store.ts';
export { UndoRefusedError } from './internal/changes/change-records.ts';
export {
  CURATOR_API,
  CuratorRefusalError,
  KEY_PLACES_API,
  type CuratorApi,
  type CuratorOutcome,
  type DossierRelinker,
  type KeyPlacesApi,
  type KeyPlacesReport,
  type MoveOutcome,
  type SplitOutcome,
} from './places.api.ts';
export {
  DEMO_AREAS_API,
  PLACE_CARDS_API,
  PLACE_PHOTOS_API,
  type PlaceCard,
  type PlaceCardsApi,
  type WikimediaReading,
  type DemoArea,
  type DemoAreasApi,
  type PhotoReadingReport,
  type PlacePhotosApi,
} from './places.api.ts';
export {
  CITY_REFRESH_API,
  FRESHNESS_CHECKS_API,
  UnknownFreshnessCheckError,
  type CityRefreshApi,
  type CityRefreshReport,
  type CityVersionReferrers,
  type FreshnessCheck,
  type FreshnessChecksApi,
  type FreshnessRunReport,
} from './places.api.ts';
export { SOURCES_API, type CheckChanged, type SourcesApi } from './places.api.ts';
export {
  HOURS_API,
  PLACE_CHANGES_API,
  SEED_API,
  TERRITORIES_API,
  type AccessLevel,
  type CombinedAccessRules,
  type CuratorRef,
  type PlaceChangesApi,
  type PlaceReferrers,
  type HolidayCalendarDay,
  type HoursApi,
  type HoursHorizon,
  type PublishedCity,
  type ResolvedHours,
  type ResolvedInterval,
  type SeedApi,
  type SeedSource,
  type SeedSummary,
  type TerritoriesApi,
} from './places.api.ts';
export { CHANGE_QUEUE_API, HELD_RUN_RELEASE_JOB, type ChangeQueueApi } from './places.api.ts';
export { HELD_RUN_RELEASER, type HeldRunReleaser } from './internal/queue/held-run-releaser.ts';
export { WEBSITES_API, type WebsitesApi } from './places.api.ts';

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
  FIXED_TOWN_SOURCES,
  type FixedTownMapReport,
  type FixedTownSourcesApi,
} from './internal/sources/fixed-town-sources.ts';
export {
  HOURS_API,
  SEED_API,
  TERRITORIES_API,
  type AccessLevel,
  type CombinedAccessRules,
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

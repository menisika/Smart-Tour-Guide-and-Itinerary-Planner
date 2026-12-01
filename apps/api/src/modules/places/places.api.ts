/**
 * The public interface of the places module.
 *
 * The module owns the base of Places — regions, cities, areas, the kinds of
 * Place, and the Place with its names, themes, Access Rules, parking points
 * and Entrances (specification §3.2; ADR-0030, ADR-0031) — in the Postgres
 * schema `places`. The shapes it stores and offers are those of
 * `packages/contracts`, named again below so that another module takes them
 * from here. A city, a kind, a theme and a language are identifiers in all of
 * them: which exist is data (`PLC-8`, `NFR-21`, `NFR-26`), and a Travel Mode
 * is one of three values wherever a field depends on it (`NFR-37`).
 *
 * PLACEHOLDER: the interface itself still asks one question, with a fixed
 * answer. The published city versions (ADR-0010) and the operations on the
 * base give it substance.
 */
export type {
  AccessRules,
  Area,
  Boundary,
  City,
  Entrance,
  GeoPoint,
  HoursConfidence,
  ParkingPoint,
  Place,
  PlaceExperience,
  PlaceKind,
  PlaceKindRole,
  PlaceName,
  PlaceNameOrigin,
  PlaceStatus,
  PlaceThemeScore,
  Price,
  Region,
  TravelMode,
} from '@promenade/contracts';

export const PLACES_API = Symbol('PlacesApi');

/** Identifies one immutable, published version of a city's data (ADR-0010, point 4). */
export interface CityVersionRef {
  readonly cityId: string;
  readonly versionId: string;
}

export interface PlacesApi {
  /** The version of the city that planning must read, or `null` if none is published. */
  publishedCityVersion(cityId: string): Promise<CityVersionRef | null>;
}

import type { City, CityBlob, CityMap, GeoPoint, TravelMode } from '@promenade/contracts';

/**
 * The two parts that the build of a city version calls (S1.1-06), each behind
 * an interface so that the build is written and tested against doubles of
 * them. Each writes its files to the object store by the hash of their
 * content and answers with what it wrote; neither knows the manifest.
 *
 * A build is a function of its inputs: the same inputs give the same bytes
 * and therefore the same blobs, whenever and wherever it runs.
 */

/** A Place of the version as the network needs it: where it stands, and nothing else. */
export interface NetworkPlace {
  readonly placeId: string;
  readonly location: GeoPoint;
}

export interface CityNetworkRequest {
  readonly city: City;
  readonly travelMode: TravelMode;
  /**
   * The Places of the version, in the order that numbers them in the matrix:
   * the Place at index `i` is the Place `i` of the `PMX` file.
   */
  readonly places: readonly NetworkPlace[];
  /** Pairs of Places farther apart than this are left out of the matrix. */
  readonly cutOffSeconds: number;
}

export interface CityNetworkOutcome {
  /** The pedestrian graph, a `PGR` file. */
  readonly graph: CityBlob;
  /** Where the nodes of the graph are, a `PGN` file (`docs/development.md`). */
  readonly nodes: CityBlob;
  /** The sparse matrix between the Places, a `PMX` file. */
  readonly matrix: CityBlob;
  /**
   * The Places that reach no other Place within the cut-off, by identifier, in
   * ascending order: listed, never dropped in silence.
   */
  readonly unreachablePlaceIds: readonly string[];
}

/** Builds the graph of a city from its streets, and the matrix between its Places. */
export interface CityNetworkBuilder {
  /**
   * What the network of the request is a function of, as one hash: the city's
   * ground and margin, what its streets are read from, the Places with their
   * points in their order, the cut-off and the builder's own settings (S1.3-07).
   * Two requests with one key give the same files, so a build may take them
   * from the version it follows instead of building them again.
   */
  inputKeyOf(request: CityNetworkRequest): Promise<string>;
  /**
   * Answers `mode-not-built` for a Travel Mode whose network is not built
   * yet — only `foot` is before S4 (`NFR-37`).
   */
  buildNetwork(
    request: CityNetworkRequest,
  ): Promise<
    | ({ readonly outcome: 'built' } & CityNetworkOutcome)
    | { readonly outcome: 'mode-not-built'; readonly travelMode: TravelMode }
  >;
}
export const CITY_NETWORK_BUILDER = Symbol('CityNetworkBuilder');

/** Cuts the base map of a city and puts the archive into the public bucket. */
export interface CityMapCutter {
  /**
   * What the map of the city is a function of, as one hash: the area cut —
   * the city's ground and margin — and the source, which its address pins
   * (S1.3-07). Two cuts with one key give the same archive, so a build may
   * take it from the version it follows, asking the source nothing.
   */
  inputKeyOf(city: City, source?: string): string;
  /**
   * The archive covers the boundary of the city and its margin.
   *
   * @param source the archive to cut from — the build of the world map a city
   *   records as its input (S1.1-10) — or nothing for the one the
   *   configuration names for every city.
   */
  cutMap(city: City, source?: string): Promise<CityMap>;
}
export const CITY_MAP_CUTTER = Symbol('CityMapCutter');

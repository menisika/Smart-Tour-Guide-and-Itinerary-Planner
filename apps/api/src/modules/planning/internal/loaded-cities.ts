import { Inject, Injectable } from '@nestjs/common';
import type { CityVersionManifest, CityVersionPlace, TravelMode } from '@promenade/contracts';
import { type NodeCoordinates, readNodeCoordinates } from '@promenade/geo';
import {
  createRouting,
  type PedestrianGraph,
  readGraph,
  readMatrix,
  type Routing,
  type SparseMatrix,
} from '@promenade/routing';

import { PLACES_API, type PlacesApi, type PublishedCity } from '../../places/index.ts';
import { PlaceReach } from './place-reach.ts';

/**
 * A published version of a city as planning works on it: its files read into
 * the graph, the matrix and the coordinates of the nodes, with the two ports
 * of `routing` over them.
 */
export interface LoadedCity {
  readonly manifest: CityVersionManifest;
  readonly travelMode: TravelMode;
  /** The Places of the version, in the order that numbers them in the matrix. */
  readonly places: readonly CityVersionPlace[];
  /** The index of each Place in that order, by its identifier. */
  readonly placeIndex: ReadonlyMap<string, number>;
  readonly graph: PedestrianGraph;
  readonly matrix: SparseMatrix;
  /** Where the nodes of the graph are. */
  readonly nodes: NodeCoordinates;
  readonly routing: Routing;
  /** Which Places a Route between two nodes could hold; see {@link PlaceReach}. */
  readonly reach: PlaceReach;
}

/** Reads the files of a version. The same bytes always give the same city. */
export function loadCity(published: PublishedCity, travelMode: TravelMode): LoadedCity {
  const { manifest, places } = published;
  const graph = readGraph(published.graph, travelMode);
  const matrix = readMatrix(published.matrix, travelMode);
  const nodes = readNodeCoordinates(published.nodes, graph.nodeCount);
  if (matrix.placeCount !== places.length) {
    throw new Error(
      `The version ${manifest.versionId} of the city ${manifest.cityId} lists ${places.length} Places, and its matrix has ${matrix.placeCount}.`,
    );
  }

  return {
    manifest,
    travelMode,
    places,
    placeIndex: new Map(places.map((place, index) => [place.placeId, index])),
    graph,
    matrix,
    nodes,
    routing: createRouting({ graph, matrix }),
    reach: new PlaceReach(graph, matrix),
  };
}

interface Held {
  readonly versionId: string;
  readonly city: LoadedCity;
}

/**
 * How many versions that are not published a process keeps loaded at once:
 * those of the Routes saved or copied before a refresh, edited now and then
 * (S1.3-07). One let go is loaded again when it is next asked for.
 */
export const EARLIER_VERSIONS_LOADED = 4;

/**
 * The published version of each city, loaded when first needed and kept in
 * memory by city and version (ADR-0009, point 4).
 *
 * Which version is the published one is asked of the places module on every
 * request — it asks the database, with no timer and no signal — so a version
 * published a moment ago is planned on by the next request. A version that is
 * no longer the published one is let go the moment its successor is loaded:
 * one version per city and Travel Mode is held, never two.
 */
@Injectable()
export class LoadedCities {
  private readonly held = new Map<string, Held>();
  /** Versions that are not the published one, by `<Travel Mode> <city> <version>`, the last asked for last. */
  private readonly earlier = new Map<string, LoadedCity>();

  constructor(@Inject(PLACES_API) private readonly places: PlacesApi) {}

  /**
   * The published version of the city for the Travel Mode, or `null` when
   * the city is unknown, has no published version, or its version has no
   * network for that mode.
   */
  async published(cityId: string, travelMode: TravelMode): Promise<LoadedCity | null> {
    const published = await this.places.publishedCity(cityId, travelMode);
    const key = `${travelMode} ${cityId}`;
    if (published === null) {
      this.held.delete(key);
      return null;
    }

    const { versionId } = published.manifest;
    const known = this.held.get(key);
    if (known?.versionId === versionId) return known.city;

    // Nothing is awaited between the look and the write: a version is read once.
    const city = loadCity(published, travelMode);
    this.held.set(key, { versionId, city });
    return city;
  }

  /**
   * One version of the city, published now or earlier, for the Travel Mode
   * (S1.3-07): what a Route saved or copied before a refresh is edited on.
   * `null` when the places module keeps no such version, or it has no
   * network for that mode. The published one is the one {@link published}
   * holds; an earlier one is loaded once and kept, a few at most.
   */
  async version(
    cityId: string,
    versionId: string,
    travelMode: TravelMode,
  ): Promise<LoadedCity | null> {
    const published = await this.published(cityId, travelMode);
    if (published?.manifest.versionId === versionId) return published;

    const key = `${travelMode} ${cityId} ${versionId}`;
    const known = this.earlier.get(key);
    if (known !== undefined) {
      this.earlier.delete(key);
      this.earlier.set(key, known);
      return known;
    }
    const read = await this.places.cityVersion(cityId, versionId, travelMode);
    if (read === null) return null;
    const city = this.earlier.get(key) ?? loadCity(read, travelMode);
    this.earlier.set(key, city);
    while (this.earlier.size > EARLIER_VERSIONS_LOADED) {
      const [oldest] = this.earlier.keys();
      if (oldest === undefined) break;
      this.earlier.delete(oldest);
    }
    return city;
  }

  /** The identifier of the version of the city that is published now, or `null`. */
  async publishedVersionId(cityId: string): Promise<string | null> {
    return (await this.places.publishedCityVersion(cityId))?.versionId ?? null;
  }

  /** Which versions are held, as `<Travel Mode> <city> <version>`: for tests and for whoever reports. */
  heldVersions(): readonly string[] {
    return [
      ...[...this.held].map(([key, { versionId }]) => `${key} ${versionId}`),
      ...this.earlier.keys(),
    ];
  }
}

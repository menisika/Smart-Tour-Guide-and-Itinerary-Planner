import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CityBlob, TravelMode } from '@promenade/contracts';
import { writeGraph, writeMatrix } from '@promenade/routing';

import { OBJECT_STORE, type ObjectStore } from '../../../../../ports/object-store/index.ts';
import type {
  CityNetworkBuilder,
  CityNetworkOutcome,
  CityNetworkRequest,
} from '../city-build.api.ts';
import { writeNodeCoordinates } from '@promenade/geo';

import { canonicalJson, sha256Hex } from '../../city-version/canonical-json.ts';
import {
  buildPedestrianNetwork,
  DEFAULT_PEDESTRIAN_NETWORK_SETTINGS,
  PEDESTRIAN_NETWORK_SETTINGS,
  type PedestrianNetworkSettings,
} from './pedestrian-network.ts';
import { STREET_EXTRACT_SOURCE, type StreetExtractSource } from './street-extract.ts';

/**
 * The three files of a network in the object store. They are ours alone until
 * a device is handed a cut of the graph (S4), so they lie in the private
 * bucket, beside the Places of a version.
 */
const FILES = {
  graph: { prefix: 'city-versions/graphs', extension: 'pgr' },
  nodes: { prefix: 'city-versions/nodes', extension: 'pgn' },
  matrix: { prefix: 'city-versions/matrices', extension: 'pmx' },
} as const;
const MEDIA_TYPE = 'application/octet-stream';

/** Orders identifiers by their UTF-16 code units: the same on every machine. */
function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Builds the network of a city that is walked: the pedestrian graph from the
 * streets of the map, the coordinates of its nodes, and the sparse matrix
 * between the Places — and writes the three by the hash of their content.
 *
 * Travel Mode is a parameter of the build as it is of every travel time
 * (`NFR-37`). Before S4 only the walk has a network; bicycle and car are
 * answered "mode not built", and their builds — Valhalla as a batch step
 * (ADR-0009, point 6) — take their place behind the same interface.
 */
@Injectable()
export class PedestrianNetworkBuilder implements CityNetworkBuilder {
  private readonly settings: PedestrianNetworkSettings;

  constructor(
    @Inject(OBJECT_STORE) private readonly files: ObjectStore,
    @Inject(STREET_EXTRACT_SOURCE) private readonly streets: StreetExtractSource,
    @Optional() @Inject(PEDESTRIAN_NETWORK_SETTINGS) settings?: PedestrianNetworkSettings,
  ) {
    this.settings = settings ?? DEFAULT_PEDESTRIAN_NETWORK_SETTINGS;
  }

  async inputKeyOf(request: CityNetworkRequest): Promise<string> {
    return sha256Hex(
      new TextEncoder().encode(
        canonicalJson({
          network: 'pedestrian',
          format: 1,
          cityId: request.city.cityId,
          boundary: JSON.parse(JSON.stringify(request.city.boundary)) as never,
          marginMeters: request.city.graphMarginMeters,
          travelMode: request.travelMode,
          streets: await this.streets.identityOf(request.city),
          places: request.places.map(({ placeId, location }) => [
            placeId,
            location.latitude,
            location.longitude,
          ]),
          cutOffSeconds: request.cutOffSeconds,
          settings: JSON.parse(JSON.stringify(this.settings)) as never,
        }),
      ),
    );
  }

  async buildNetwork(
    request: CityNetworkRequest,
  ): Promise<
    | ({ readonly outcome: 'built' } & CityNetworkOutcome)
    | { readonly outcome: 'mode-not-built'; readonly travelMode: TravelMode }
  > {
    if (request.travelMode !== 'foot') {
      return { outcome: 'mode-not-built', travelMode: request.travelMode };
    }

    const network = buildPedestrianNetwork({
      streets: await this.streets.streetsOf(request.city),
      boundary: request.city.boundary,
      marginMeters: request.city.graphMarginMeters,
      places: request.places,
      cutOffSeconds: request.cutOffSeconds,
      settings: this.settings,
    });

    // One after another: the same order of writes on every run.
    const graph = await this.store('graph', writeGraph(network.graph));
    const nodes = await this.store('nodes', writeNodeCoordinates(network.nodes));
    const matrix = await this.store('matrix', writeMatrix(network.matrix));

    return {
      outcome: 'built',
      graph,
      nodes,
      matrix,
      unreachablePlaceIds: network.unreachablePlaces
        .map((place) => request.places[place]?.placeId ?? '')
        .sort(compareIds),
    };
  }

  private async store(file: keyof typeof FILES, content: Uint8Array): Promise<CityBlob> {
    const stored = await this.files.put({
      bucket: 'private',
      prefix: FILES[file].prefix,
      content,
      mediaType: MEDIA_TYPE,
      extension: FILES[file].extension,
    });

    return {
      bucket: stored.bucket,
      key: stored.key,
      sha256: stored.sha256,
      size: stored.size,
      mediaType: MEDIA_TYPE,
    };
  }
}

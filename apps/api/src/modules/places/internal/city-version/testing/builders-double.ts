import type { CityBlob, TravelMode } from '@promenade/contracts';

import type { ObjectStore } from '../../../../../ports/object-store/index.ts';
import type {
  CityMapCutter,
  CityNetworkBuilder,
  CityNetworkRequest,
} from '../../city-build/city-build.api.ts';
import { canonicalJsonBytes, sha256Hex } from '../canonical-json.ts';

/**
 * Doubles of the two parts the build of a city version calls — the network of
 * the streets and the cut of the map — for its tests. Each writes files to
 * the object store it is handed and answers with what it wrote, as the real
 * ones do; what the files hold is not a graph and not a map, only a function
 * of what the double was asked: the same request gives the same bytes, and
 * anything else gives others.
 */

async function stored(
  files: ObjectStore,
  bucket: CityBlob['bucket'],
  prefix: string,
  extension: string,
  content: Uint8Array,
): Promise<CityBlob> {
  const mediaType = 'application/octet-stream';
  const put = await files.put({ bucket, prefix, content, mediaType, extension });

  return { bucket: put.bucket, key: put.key, sha256: put.sha256, size: put.size, mediaType };
}

export interface NetworkBuilderDouble extends CityNetworkBuilder {
  /** Every request it was sent, in order. */
  readonly requests: CityNetworkRequest[];
  /** What stands for the streets of every city: change it, and every network changes. */
  streets: string;
  /** The Places it reports as reaching no other, whichever city is built. */
  unreachablePlaceIds: readonly string[];
}

/** Builds a "network" for the given Travel Modes and answers `mode-not-built` for the others. */
export function networkBuilderDouble(
  files: ObjectStore,
  builtModes: readonly TravelMode[] = ['foot'],
): NetworkBuilderDouble {
  const double: NetworkBuilderDouble = {
    requests: [],
    streets: 'the streets as they were first drawn',
    unreachablePlaceIds: [],

    inputKeyOf(request) {
      return Promise.resolve(
        sha256Hex(
          canonicalJsonBytes({
            streets: double.streets,
            cityId: request.city.cityId,
            marginMeters: request.city.graphMarginMeters,
            travelMode: request.travelMode,
            places: request.places.map(({ placeId, location }) => [
              placeId,
              location.latitude,
              location.longitude,
            ]),
            cutOffSeconds: request.cutOffSeconds,
          }),
        ),
      );
    },

    async buildNetwork(request) {
      double.requests.push(request);
      if (!builtModes.includes(request.travelMode)) {
        return { outcome: 'mode-not-built', travelMode: request.travelMode };
      }

      const asked = {
        streets: double.streets,
        cityId: request.city.cityId,
        marginMeters: request.city.graphMarginMeters,
        travelMode: request.travelMode,
      };
      const places = request.places.map(({ placeId, location }) => ({
        placeId,
        latitude: location.latitude,
        longitude: location.longitude,
      }));

      return {
        outcome: 'built',
        graph: await stored(
          files,
          'private',
          'city-versions/graph',
          'pgr',
          canonicalJsonBytes({ file: 'graph', ...asked }),
        ),
        nodes: await stored(
          files,
          'private',
          'city-versions/nodes',
          'pgn',
          canonicalJsonBytes({ file: 'nodes', ...asked }),
        ),
        matrix: await stored(
          files,
          'private',
          'city-versions/matrix',
          'pmx',
          canonicalJsonBytes({
            file: 'matrix',
            ...asked,
            places,
            cutOffSeconds: request.cutOffSeconds,
          }),
        ),
        unreachablePlaceIds: double.unreachablePlaceIds.filter((placeId) =>
          request.places.some((place) => place.placeId === placeId),
        ),
      };
    },
  };

  return double;
}

export interface MapCutterDouble extends CityMapCutter {
  /** The cities it was asked to cut the map of, in order. */
  readonly cut: string[];
  /** The source each cut was asked to be made from, in order: `null` for the configured one. */
  readonly sources: (string | null)[];
  /** What stands for the configured source of the map: change it, and every archive changes. */
  source: string;
}

/**
 * Cuts a "map": an archive in the public bucket that is a function of the
 * city and of the source — the one it is handed, or else the configured one.
 */
export function mapCutterDouble(files: ObjectStore): MapCutterDouble {
  const double: MapCutterDouble = {
    cut: [],
    sources: [],
    source: 'the map as it was first drawn',

    inputKeyOf(city, source) {
      return sha256Hex(
        canonicalJsonBytes({
          source: source ?? double.source,
          cityId: city.cityId,
          marginMeters: city.graphMarginMeters,
          boundary: city.boundary,
        }),
      );
    },

    async cutMap(city, source) {
      double.cut.push(city.cityId);
      double.sources.push(source ?? null);

      return {
        archive: await stored(
          files,
          'public',
          'city-versions/map',
          'pmtiles',
          canonicalJsonBytes({
            file: 'map',
            source: source ?? double.source,
            cityId: city.cityId,
            marginMeters: city.graphMarginMeters,
            boundary: city.boundary,
          }),
        ),
        attribution: 'the people who drew the map',
      };
    },
  };

  return double;
}

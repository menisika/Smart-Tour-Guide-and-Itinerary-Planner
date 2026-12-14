import { Inject, Injectable } from '@nestjs/common';
import type { City, CityMap } from '@promenade/contracts';

import { OBJECT_STORE, type ObjectStore } from '../../../../../ports/object-store/index.ts';
import type { CityMapCutter } from '../city-build.api.ts';
import {
  type MapArchiveHeader,
  MapArchiveError,
  readMapArchiveHeader,
  readMapArchiveMetadata,
  sectionOf,
  tileEntriesOf,
  zoomOfTileId,
} from './map-archive.ts';
import { type MapArea, bboxArgument, mapAreaOf } from './map-area.ts';
import { attributionOf } from './map-attribution.ts';
import { canonicalJson, sha256Hex } from '../../city-version/canonical-json.ts';
import { MAP_EXTRACTOR, type MapExtractor } from './map-extractor.ts';
import { CITY_MAP_SETTINGS, type CityMapSettings } from './map-settings.ts';

/**
 * Where the map of a city lies in the object store, beside the other files of
 * a version. In the public bucket: the web and the phone read it straight
 * from there, with no tile server between (ADR-0008, point 3).
 */
const MAP_FILE = { prefix: 'city-versions/maps', extension: 'pmtiles' } as const;
/** The media type the specification of the format names for it. */
export const MAP_ARCHIVE_MEDIA_TYPE = 'application/vnd.pmtiles';

/** A city was to be built and no source of the map is configured. */
export class MapSourceNotConfiguredError extends Error {
  constructor() {
    super(
      'No map source is configured: the map of a city is cut from one archive, and the configuration names it — ' +
        'the address of a published build, or the path of a file.',
    );
    this.name = 'MapSourceNotConfiguredError';
  }
}

/**
 * The source was cut and does not draw the city: the cut holds no tile at the
 * deepest zoom of the source, only what the upper zooms show of everywhere.
 * A version published with it would have a blank map behind its Routes.
 */
export class MapSourceLacksCityError extends Error {
  constructor(
    readonly cityId: string,
    readonly source: string,
    area: MapArea,
    header: MapArchiveHeader,
    deepestZoom: number | null,
  ) {
    super(
      `The map source "${source}" does not draw the city "${cityId}" (${bboxArgument(area)}): ` +
        (deepestZoom === null
          ? 'the cut holds no tile'
          : `the cut holds tiles down to zoom ${deepestZoom}, and the source goes down to zoom ${header.maxZoom}`) +
        '. Point the map source at an archive that covers the city.',
    );
    this.name = 'MapSourceLacksCityError';
  }
}

/**
 * Cuts the base map of a city (ADR-0008, point 1): the box around its
 * boundary and its margin, out of the configured source, into the public
 * bucket by the hash of its content. The source is the one the city records,
 * or else the one configured for every city.
 *
 * The answer is a function of the city, the source and the tool: the same
 * three give the same bytes, the same object and the same hash, so a version
 * built twice names one map (ADR-0010, points 4 and 5). Which archive is the
 * source is configuration and nothing here knows it (`NFR-23`); which city is
 * an argument (`NFR-21`).
 */
@Injectable()
export class PmtilesCityMapCutter implements CityMapCutter {
  constructor(
    @Inject(OBJECT_STORE) private readonly files: ObjectStore,
    @Inject(MAP_EXTRACTOR) private readonly extractor: MapExtractor,
    @Inject(CITY_MAP_SETTINGS) private readonly settings: CityMapSettings,
  ) {}

  inputKeyOf(city: City, sourceOfCity?: string): string {
    const area = mapAreaOf(city.boundary, city.graphMarginMeters);
    return sha256Hex(
      new TextEncoder().encode(
        canonicalJson({
          map: 'pmtiles',
          bbox: bboxArgument(area),
          source: sourceOfCity ?? this.settings.source,
        }),
      ),
    );
  }

  async cutMap(city: City, sourceOfCity?: string): Promise<CityMap> {
    const source = sourceOfCity ?? this.settings.source;
    if (source === null) throw new MapSourceNotConfiguredError();

    const area = mapAreaOf(city.boundary, city.graphMarginMeters);
    const archive = await this.extractor.extract({ source, area });

    const header = readMapArchiveHeader(archive);
    if (header.tileType !== 'mvt') {
      throw new MapArchiveError(
        `the map source "${source}" holds ${header.tileType} tiles, and a base map is vector tiles`,
      );
    }
    const deepestZoom = deepestZoomOf(archive, header);
    if (deepestZoom === null || deepestZoom < header.maxZoom) {
      throw new MapSourceLacksCityError(city.cityId, source, area, header, deepestZoom);
    }
    // The cut keeps the metadata of its source, and with it the credit.
    const attribution = attributionOf(
      readMapArchiveMetadata(header, sectionOf(archive, header.metadata)),
    );

    const stored = await this.files.put({
      bucket: 'public',
      prefix: MAP_FILE.prefix,
      content: archive,
      mediaType: MAP_ARCHIVE_MEDIA_TYPE,
      extension: MAP_FILE.extension,
    });

    return {
      archive: {
        bucket: stored.bucket,
        key: stored.key,
        sha256: stored.sha256,
        size: stored.size,
        mediaType: MAP_ARCHIVE_MEDIA_TYPE,
      },
      attribution,
    };
  }
}

/** The zoom of the deepest tile an archive holds, or `null` when it holds none. */
function deepestZoomOf(archive: Uint8Array, header: MapArchiveHeader): number | null {
  let deepest: number | null = null;
  for (const entry of tileEntriesOf(archive, header)) {
    const zoom = zoomOfTileId(entry.tileId + entry.runLength - 1);
    if (deepest === null || zoom > deepest) deepest = zoom;
  }
  return deepest;
}

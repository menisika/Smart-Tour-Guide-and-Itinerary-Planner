/**
 * Cutting an area out of a map archive, behind an interface: the cutter of a
 * city's map is written and tested against a double of it, and the one
 * implementation that starts the `pmtiles` tool is `pmtiles-extractor.ts`.
 */
import type { MapArea } from './map-area.ts';

export interface MapExtractRequest {
  /**
   * The archive that is cut: the address of a published build, or the path of
   * a file — one that Planetiler generated, or a fixture.
   */
  readonly source: string;
  readonly area: MapArea;
}

export interface MapExtractor {
  /**
   * The bytes of an archive that holds the tiles of the area, at every zoom
   * the source has, with the metadata of the source. The same source and the
   * same area give the same bytes.
   *
   * Throws {@link MapSourceUnavailableError} when the source cannot be cut,
   * and {@link MapToolError} when the tool cannot be run at all.
   */
  extract(request: MapExtractRequest): Promise<Uint8Array>;
}
export const MAP_EXTRACTOR = Symbol('MapExtractor');

/**
 * The source of the map could not be cut: it is not there, it cannot be
 * reached, or it is not an archive a cut can be made from.
 *
 * The message names the way out that ADR-0008 (point 1) decided: a published
 * build is kept for about a week, and when the builds are gone the tileset is
 * generated with Planetiler from the OpenStreetMap extract of the country.
 */
export class MapSourceUnavailableError extends Error {
  constructor(
    readonly source: string,
    /** What the tool said, as it said it. */
    readonly detail: string,
  ) {
    super(
      `The map source "${source}" is unavailable: ${detail === '' ? 'the tool said nothing' : detail}\n` +
        'A published build is kept for about a week: point the map source at a build that is still there. ' +
        'When the builds are not available at all, generate the tileset from the OpenStreetMap extract ' +
        'of the country with Planetiler and point the map source at the archive it writes (ADR-0008, point 1).',
    );
    this.name = 'MapSourceUnavailableError';
  }
}

/** The tool that cuts could not be run: it is not installed, or it did not finish in time. */
export class MapToolError extends Error {
  constructor(
    readonly tool: string,
    problem: string,
  ) {
    super(`The map tool "${tool}" ${problem}.`);
    this.name = 'MapToolError';
  }
}

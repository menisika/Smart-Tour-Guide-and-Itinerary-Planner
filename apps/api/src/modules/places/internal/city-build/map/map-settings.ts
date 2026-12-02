/**
 * What the cut of a city's map is configured with. The source of the map is
 * one value (`NFR-23`; ADR-0008, point 7): replacing it — another day's
 * build, an archive Planetiler generated, a fixture — touches nothing else.
 */
export interface CityMapSettings {
  /**
   * The archive the map of every city is cut from: the address of a published
   * Protomaps build, which names its day and so pins it, or the path of a
   * file. `null` while none is configured — the API serves without one, and
   * only the build of a city needs it.
   */
  readonly source: string | null;
  /** The `pmtiles` command: a name found on the `PATH`, or a path. */
  readonly tool: string;
  /** How long one cut may take before it is given up. */
  readonly timeoutSeconds: number;
}
export const CITY_MAP_SETTINGS = Symbol('CityMapSettings');

/** The name the image installs the tool under (`Dockerfile`). */
export const DEFAULT_MAP_TOOL = 'pmtiles';

/**
 * A city of a few thousand tiles is cut from a remote build in well under a
 * minute; a quarter of an hour is a connection that has stopped answering.
 */
export const DEFAULT_MAP_CUT_TIMEOUT_SECONDS = 900;

/** The settings from what the configuration states; whatever it leaves out gets its default. */
export function cityMapSettings(stated: {
  readonly source?: string | null | undefined;
  readonly tool?: string | undefined;
  readonly timeoutSeconds?: number | undefined;
}): CityMapSettings {
  return {
    source: stated.source === undefined || stated.source === '' ? null : stated.source,
    tool: stated.tool ?? DEFAULT_MAP_TOOL,
    timeoutSeconds: stated.timeoutSeconds ?? DEFAULT_MAP_CUT_TIMEOUT_SECONDS,
  };
}

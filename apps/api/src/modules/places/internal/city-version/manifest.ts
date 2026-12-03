import {
  type CityBlob,
  type CityMap,
  type CityNetwork,
  type CityVersionInput,
  type CityVersionManifest,
  cityVersionManifestSchema,
  type CityVersionPopularity,
  travelModes,
} from '@promenade/contracts';

import { canonicalJsonBytes, sha256Hex } from './canonical-json.ts';

/** Everything a version consists of, before it has an identifier. */
export interface ManifestParts {
  readonly cityId: string;
  /** The IANA time zone of the city. */
  readonly timeZone: string;
  /** The days the opening intervals of the Places are resolved for. */
  readonly horizon: { readonly firstDay: string; readonly days: number };
  /** The blob of the Places, and how many it holds. */
  readonly places: CityBlob;
  readonly placeCount: number;
  /** One network per Travel Mode that is built, in any order. */
  readonly networks: readonly CityNetwork[];
  readonly map: CityMap;
  /** What scored the Places, in any order; a name written twice counts once. */
  readonly scoreVersions: readonly string[];
  /**
   * The files the version was built from, in any order (S1.1-10): empty for a
   * city built from the files beside the code.
   */
  readonly inputs: readonly CityVersionInput[];
  /** What the popularity values were composed from, its Sources in any order; `null` when no value was. */
  readonly popularity: CityVersionPopularity | null;
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The manifest of a city version (ADR-0010, points 4 and 5): its blobs by
 * hash, and an identifier that is the hash of everything else in it.
 *
 * Every blob is named by the hash of its content, so the identifier is a
 * function of every byte of the version and of the few values the manifest
 * holds itself — the city, its time zone, the horizon, the walking cut-off,
 * what scored the Places, the snapshots it was built from, the configuration
 * and Sources of its popularity. The same inputs give the same identifier, on
 * any machine and on any day; one changed byte anywhere gives another.
 *
 * Lists whose order says nothing are put in one order first: the networks in
 * the order of the Travel Modes, the score versions by their names, the
 * inputs by role, the Sources of popularity by their identifiers.
 */
export function manifestOf(parts: ManifestParts): CityVersionManifest {
  const content = {
    formatVersion: 1 as const,
    cityId: parts.cityId,
    timeZone: parts.timeZone,
    horizon: { firstDay: parts.horizon.firstDay, days: parts.horizon.days },
    places: parts.places,
    placeCount: parts.placeCount,
    networks: [...parts.networks].sort(
      (a, b) => travelModes.indexOf(a.travelMode) - travelModes.indexOf(b.travelMode),
    ),
    map: parts.map,
    scoreVersions: [...new Set(parts.scoreVersions)].sort(),
    inputs: [...parts.inputs]
      .map(({ role, sourceId, snapshotId, sha256 }) => ({ role, sourceId, snapshotId, sha256 }))
      .sort((a, b) => byText(a.role, b.role) || byText(a.snapshotId, b.snapshotId)),
    popularity:
      parts.popularity === null
        ? null
        : {
            configId: parts.popularity.configId,
            sources: [...parts.popularity.sources]
              .map(({ sourceId, licence, snapshotId }) => ({ sourceId, licence, snapshotId }))
              .sort((a, b) => byText(a.sourceId, b.sourceId)),
            restricted: parts.popularity.restricted,
          },
  };

  // Checked before it is hashed: what is not a manifest gets no identifier.
  const checked = cityVersionManifestSchema.parse({ ...content, versionId: 'not-issued-yet' });
  const { versionId: _placeholder, ...identified } = checked;

  return { ...checked, versionId: sha256Hex(canonicalJsonBytes(identified)) };
}

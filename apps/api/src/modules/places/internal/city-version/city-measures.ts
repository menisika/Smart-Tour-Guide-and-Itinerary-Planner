import type { AccessRules, TravelMode } from '@promenade/contracts';
import { distanceMeters, type NodeCoordinates, pointOfNode } from '@promenade/geo';
import type { PedestrianGraph } from '@promenade/routing';

import type { CombinedAccessRules } from '../../places.api.ts';

/**
 * Two measures of a built city that S1.2-05 needs and no build records
 * (S1.1-10): how far each Place of the version stands from the street it was
 * joined to, and how many opening hours depend on sunrise or sunset. They
 * measure only: what a network joins, and how hours are resolved, stay as
 * they are.
 */

/** The upper bounds of the bands the distances are counted in, in metres. */
export const SNAP_BANDS_METERS = [10, 25, 50, 100, 250] as const;

/** How many of the farthest joins are listed by Place. */
export const FARTHEST_LISTED = 10;

/** How many Places with hours that follow the sun are listed by their hours. */
export const SUN_EXAMPLES_LISTED = 10;

/**
 * The variable times of the format of opening hours that move with the sun
 * (the `opening_hours` specification of the map: `sunrise`, `sunset`, `dawn`,
 * `dusk`).
 */
const SUN_TIME = /\b(sunrise|sunset|dawn|dusk)\b/i;

/** Distances in metres, to a tenth, by the nearest-rank percentile. */
export interface DistanceSummary {
  readonly places: number;
  readonly median: number;
  readonly p90: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
}

/** How far the Places of a version stand from the streets of one network. */
export interface SnapMeasures {
  readonly travelMode: TravelMode;
  /** The Places of the version. */
  readonly places: number;
  /** The Places the network joined to no street: no edge leaves their node. */
  readonly offTheStreets: readonly string[];
  /** Every joined Place; `null` when none was joined. */
  readonly all: DistanceSummary | null;
  /** The joined Places that are Territories, whose point is often far inside them. */
  readonly territories: DistanceSummary | null;
  /** The joined Places that are not Territories. */
  readonly others: DistanceSummary | null;
  /**
   * How many joined Places stand within each band and beyond the last: the
   * bound is inclusive, and `null` stands for "farther than every bound".
   */
  readonly bands: readonly { readonly upToMeters: number | null; readonly places: number }[];
  /** The farthest joins, the farthest first; ties by Place identifier. */
  readonly farthest: readonly {
    readonly placeId: string;
    readonly meters: number;
    readonly territory: boolean;
  }[];
}

/** How many opening hours of a city depend on sunrise or sunset. */
export interface SunHoursMeasures {
  /** Places of the base with opening hours of their own. */
  readonly withOwnHours: number;
  /** Of those, the ones whose hours name a time of the sun. */
  readonly followTheSun: number;
  /** Of those, the ones in the version. */
  readonly followTheSunInVersion: number;
  /**
   * Places of the version bound by such hours: their own, or those of a
   * Territory above them — a fountain in a park that closes at dusk.
   */
  readonly boundBySunInVersion: number;
  /** Some of them with their hours, in ascending order of Place identifier. */
  readonly examples: readonly { readonly placeId: string; readonly openingHours: string }[];
}

/** Both measures of the published version of a city. */
export interface CityMeasures {
  readonly cityId: string;
  readonly versionId: string;
  readonly snapping: readonly SnapMeasures[];
  readonly sunHours: SunHoursMeasures;
}

function tenths(meters: number): number {
  return Math.round(meters * 10) / 10;
}

/** As the database orders the identifiers it issued: by their number. */
function byIssuedNumber(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/** The nearest-rank summary of the distances, or `null` for none. */
export function summaryOf(meters: readonly number[]): DistanceSummary | null {
  if (meters.length === 0) return null;
  const sorted = [...meters].sort((a, b) => a - b);
  const rank = (share: number): number =>
    tenths(sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0);

  return {
    places: sorted.length,
    median: rank(0.5),
    p90: rank(0.9),
    p95: rank(0.95),
    p99: rank(0.99),
    max: rank(1),
  };
}

/**
 * How far each Place of the version stands from the street it is joined to,
 * read from the network as it was published: a Place stands at a node of its
 * own, `placeNode` of the matrix, and the edges that leave it lead to the
 * streets. The distance is the straight one to the nearest of their heads.
 */
export function snapMeasures(network: {
  readonly travelMode: TravelMode;
  /** The Places of the version, in the order that numbers them in the matrix. */
  readonly placeIds: readonly string[];
  /** Which of them are Territories. */
  readonly territories: ReadonlySet<string>;
  readonly graph: PedestrianGraph;
  readonly nodes: NodeCoordinates;
  /** The node each Place stands at, by its number in the matrix. */
  readonly placeNode: ArrayLike<number>;
}): SnapMeasures {
  const { graph, nodes, placeNode, placeIds, territories } = network;
  if (placeNode.length !== placeIds.length) {
    throw new RangeError(
      `The matrix numbers ${placeNode.length} Places, and the version holds ${placeIds.length}.`,
    );
  }

  const offTheStreets: string[] = [];
  const joined: { placeId: string; meters: number; territory: boolean }[] = [];
  placeIds.forEach((placeId, index) => {
    const node = placeNode[index] ?? 0;
    const at = pointOfNode(nodes, node);
    let nearest = Infinity;
    for (let edge = graph.firstOut[node] ?? 0; edge < (graph.firstOut[node + 1] ?? 0); edge += 1) {
      nearest = Math.min(nearest, distanceMeters(at, pointOfNode(nodes, graph.head[edge] ?? 0)));
    }

    if (nearest === Infinity) offTheStreets.push(placeId);
    else joined.push({ placeId, meters: nearest, territory: territories.has(placeId) });
  });

  const bands = [...SNAP_BANDS_METERS, null].map((upToMeters, band) => {
    const above = band === 0 ? -Infinity : (SNAP_BANDS_METERS[band - 1] ?? Infinity);
    const bound = upToMeters ?? Infinity;
    return {
      upToMeters,
      places: joined.filter((one) => one.meters > above && one.meters <= bound).length,
    };
  });

  return {
    travelMode: network.travelMode,
    places: placeIds.length,
    offTheStreets,
    all: summaryOf(joined.map((one) => one.meters)),
    territories: summaryOf(joined.filter((one) => one.territory).map((one) => one.meters)),
    others: summaryOf(joined.filter((one) => !one.territory).map((one) => one.meters)),
    bands,
    farthest: [...joined]
      .sort((a, b) => b.meters - a.meters || byIssuedNumber(a.placeId, b.placeId))
      .slice(0, FARTHEST_LISTED)
      .map((one) => ({ ...one, meters: tenths(one.meters) })),
  };
}

function followsTheSun(rules: AccessRules | null): rules is AccessRules & { openingHours: string } {
  return rules?.openingHours != null && SUN_TIME.test(rules.openingHours);
}

/**
 * How many opening hours of a city name a time of the sun — the hours a
 * resolver must know the sun of the city's days to read.
 */
export function sunHoursMeasures(city: {
  /** Every Place of the city in the base, with its own Access Rules. */
  readonly places: readonly {
    readonly placeId: string;
    readonly accessRules: AccessRules | null;
  }[];
  /** The Access Rules that bind each Place, its own and those above it. */
  readonly access: ReadonlyMap<string, CombinedAccessRules>;
  /** The Places of the version. */
  readonly inVersion: ReadonlySet<string>;
}): SunHoursMeasures {
  const withOwnHours = city.places.filter((place) => place.accessRules?.openingHours != null);
  const followTheSun = withOwnHours
    .filter((place) => followsTheSun(place.accessRules))
    .sort((a, b) => byIssuedNumber(a.placeId, b.placeId));
  const boundBySun = [...city.inVersion].filter((placeId) =>
    (city.access.get(placeId)?.levels ?? []).some((level) => followsTheSun(level.rules)),
  );

  return {
    withOwnHours: withOwnHours.length,
    followTheSun: followTheSun.length,
    followTheSunInVersion: followTheSun.filter((place) => city.inVersion.has(place.placeId)).length,
    boundBySunInVersion: boundBySun.length,
    examples: followTheSun.slice(0, SUN_EXAMPLES_LISTED).map((place) => ({
      placeId: place.placeId,
      openingHours: place.accessRules?.openingHours ?? '',
    })),
  };
}

function summaryLine(label: string, summary: DistanceSummary | null): string {
  return summary === null
    ? `${label}: none joined`
    : `${label}: ${summary.places} joined, median ${summary.median} m, p90 ${summary.p90} m, ` +
        `p95 ${summary.p95} m, p99 ${summary.p99} m, max ${summary.max} m`;
}

/** The measures as lines to print, for whoever runs them and records them for S1.2-05. */
export function cityMeasureLines(measures: CityMeasures): string[] {
  const lines = [`City "${measures.cityId}", version ${measures.versionId}`];

  for (const snap of measures.snapping) {
    lines.push(
      `Snapping (${snap.travelMode}): ${snap.places} Places, ${snap.offTheStreets.length} joined to no street` +
        (snap.offTheStreets.length === 0 ? '' : ` (${snap.offTheStreets.join(', ')})`),
      `  ${summaryLine('all', snap.all)}`,
      `  ${summaryLine('Territories', snap.territories)}`,
      `  ${summaryLine('others', snap.others)}`,
      `  bands: ${snap.bands
        .map(({ upToMeters, places }) =>
          upToMeters === null ? `beyond ${places}` : `≤${upToMeters} m ${places}`,
        )
        .join(', ')}`,
      `  farthest: ${snap.farthest
        .map((one) => `${one.placeId}${one.territory ? ' (Territory)' : ''} ${one.meters} m`)
        .join(', ')}`,
    );
  }

  const sun = measures.sunHours;
  lines.push(
    `Hours of the sun: ${sun.followTheSun} of ${sun.withOwnHours} Places with hours of their own ` +
      `name sunrise, sunset, dawn or dusk; ${sun.followTheSunInVersion} of them are in the version, ` +
      `and ${sun.boundBySunInVersion} Places of the version are bound by such hours`,
    ...sun.examples.map((one) => `  ${one.placeId}: ${one.openingHours}`),
  );
  return lines;
}

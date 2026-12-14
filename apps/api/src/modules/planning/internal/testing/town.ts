/**
 * Test only: a town small enough to read, as a published version of a city —
 * the files `routing` and `geo` read, built in memory by their own writers.
 *
 * It lies at a point of open sea and its names name nothing: a city is data,
 * and no test names one.
 *
 * ```
 *                    (stairs: a short cut from s2 to s4)
 *   s0 — s1 — s2 — s3 — s4 — s5 — s6 — s7 — s8          north ↑
 *   |    |         |         |         |    |
 *   inn  fountain  gallery   cafe      oak  far-tower        apart (no street)
 * ```
 *
 * The street nodes stand 100 m apart and a stretch takes 80 s; a Place
 * stands 25 m south of its street node, 20 s away.
 */
import type {
  CandidateFlags,
  CityBlob,
  CityVersionManifest,
  CityVersionPlace,
} from '@promenade/contracts';
import { degreesE7, type NodeCoordinates, writeNodeCoordinates } from '@promenade/geo';
import {
  buildGraph,
  computeSparseMatrix,
  type GraphEdge,
  writeGraph,
  writeMatrix,
} from '@promenade/routing';

import type { CityVersionRef, PlacesApi, PublishedCity } from '../../../places/index.ts';

export const TOWN_ID = 'test-town';
export const STREET_NODES = 9;
/** A hundred metres of longitude at the latitude of the town, in degrees. */
export const HUNDRED_METERS = 0.0009;
const STREET_LATITUDE = 1;
const STREET_LONGITUDE = 2;
const STRETCH_DECISECONDS = 800;
const DOOR_DECISECONDS = 200;
export const CUT_OFF_SECONDS = 2700;

/** The first day of the horizon of the town: a Monday. Its clocks are three hours ahead of UTC. */
export const FIRST_DAY = '2030-01-07';
export const TIME_ZONE = 'Etc/GMT-3';
/** Ten in the morning of the second day of the horizon, by the clocks of the town. */
export const TUESDAY_MORNING = Date.UTC(2030, 0, 8, 7, 0, 0) / 1000;

const noFlags: CandidateFlags = {
  alcohol: false,
  inside: false,
  stairs: false,
  paidEntry: false,
  religious: false,
  cemeteryOrMemorial: false,
};

export interface TownPlace {
  readonly placeId: string;
  /** The street node the Place stands by, or `null` for a Place off the streets. */
  readonly street: number | null;
  readonly place: Partial<CityVersionPlace>;
}

/** Every day of the horizon from `opens` to `closes`, hours of the town's clocks. */
export function daily(opens: number, closes: number): { opensAt: number; closesAt: number }[] {
  const midnight = Date.UTC(2030, 0, 7, -3, 0, 0) / 1000;
  return Array.from({ length: 14 }, (_, day) => ({
    opensAt: midnight + day * 86_400 + opens * 3600,
    closesAt: midnight + day * 86_400 + closes * 3600,
  }));
}

export const townPlaces: readonly TownPlace[] = [
  {
    placeId: 'inn',
    street: 0,
    place: { kindId: 'lodging', role: 'start-or-finish', experience: 'inside' },
  },
  {
    placeId: 'fountain',
    street: 1,
    place: { themeScores: [{ themeId: 'history', score: 900 }], popularity: 50 },
  },
  {
    placeId: 'gallery',
    street: 3,
    place: {
      experience: 'inside',
      intervals: daily(10, 18),
      hoursConfidence: 'known',
      themeScores: [{ themeId: 'art', score: 1000 }],
      popularity: 20,
      visitSeconds: 1800,
    },
  },
  {
    placeId: 'cafe',
    street: 5,
    place: {
      kindId: 'venue',
      experience: 'inside',
      intervals: daily(8, 22),
      hoursConfidence: 'known',
      themeScores: [{ themeId: 'food', score: 800 }],
    },
  },
  {
    placeId: 'oak',
    street: 7,
    place: { kindId: 'nature', themeScores: [{ themeId: 'nature', score: 1000 }], popularity: 5 },
  },
  {
    placeId: 'far-tower',
    street: 8,
    place: { themeScores: [{ themeId: 'views', score: 700 }], popularity: 80 },
  },
  { placeId: 'apart', street: null, place: {} },
];

function placeOf({ placeId, street, place }: TownPlace, index: number): CityVersionPlace {
  const experience = place.experience ?? 'outside';
  return {
    placeId,
    kindId: 'sight',
    categoryId: null,
    role: 'stop',
    excludedByDefault: false,
    experience,
    status: 'open',
    visitSeconds: 600,
    manual: false,
    location: {
      latitude: STREET_LATITUDE - 0.000225,
      longitude: STREET_LONGITUDE + (street ?? index + 40) * HUNDRED_METERS,
    },
    names: [{ locale: 'en', name: `The ${placeId}`, origin: 'source' }],
    hoursConfidence: 'unknown',
    intervals: null,
    flags: { ...noFlags, inside: experience === 'inside' },
    themeScores: [],
    popularity: 0,
    unknownPopularity: false,
    breakOnly: false,
    lastCheckedOn: null,
    ...place,
  };
}

const blob = (name: string): CityBlob => ({
  bucket: 'private',
  key: `city-versions/${name}`,
  sha256: '0'.repeat(64),
  size: 1,
  mediaType: 'application/octet-stream',
});

/**
 * The town as a published version. `change` rewrites its Places — another
 * list is another version, under the identifier given.
 */
export function publishedTown(
  versionId = 'town-1',
  change: (places: readonly TownPlace[]) => readonly TownPlace[] = (places) => places,
): PublishedCity {
  const listed = change(townPlaces);
  const places = listed.map(placeOf);
  const nodeCount = STREET_NODES + places.length;

  const edges: GraphEdge[] = [];
  const bothWays = (a: number, b: number, deciseconds: number, stairs = false): void => {
    edges.push({ from: a, to: b, deciseconds, stairs }, { from: b, to: a, deciseconds, stairs });
  };
  for (let node = 0; node + 1 < STREET_NODES; node += 1) {
    bothWays(node, node + 1, STRETCH_DECISECONDS);
  }
  // The short cut: two stretches in the time of half of one, by stairs.
  bothWays(2, 4, 400, true);

  const latitudeE7 = new Int32Array(nodeCount);
  const longitudeE7 = new Int32Array(nodeCount);
  for (let node = 0; node < STREET_NODES; node += 1) {
    latitudeE7[node] = degreesE7(STREET_LATITUDE);
    longitudeE7[node] = degreesE7(STREET_LONGITUDE + node * HUNDRED_METERS);
  }
  const placeNode = places.map((place, index) => {
    const node = STREET_NODES + index;
    latitudeE7[node] = degreesE7(place.location.latitude);
    longitudeE7[node] = degreesE7(place.location.longitude);
    const street = listed[index]?.street ?? null;
    if (street !== null) bothWays(street, node, DOOR_DECISECONDS);
    return node;
  });

  const graph = buildGraph({ travelMode: 'foot', nodeCount, edges });
  const nodes: NodeCoordinates = { nodeCount, latitudeE7, longitudeE7 };
  const matrix = computeSparseMatrix(graph, placeNode, CUT_OFF_SECONDS);

  const manifest: CityVersionManifest = {
    formatVersion: 1,
    cityId: TOWN_ID,
    versionId,
    timeZone: TIME_ZONE,
    horizon: { firstDay: FIRST_DAY, days: 14 },
    places: blob('places'),
    placeCount: places.length,
    networks: [
      {
        travelMode: 'foot',
        graph: blob('graph'),
        nodes: blob('nodes'),
        matrix: blob('matrix'),
        cutOffSeconds: CUT_OFF_SECONDS,
      },
    ],
    map: { archive: { ...blob('map'), bucket: 'public' }, attribution: 'Drawn for a test.' },
    scoreVersions: ['fallback-1'],
    inputs: [],
    popularity: null,
  };

  return {
    manifest,
    places,
    graph: writeGraph(graph),
    nodes: writeNodeCoordinates(nodes),
    matrix: writeMatrix(matrix),
  };
}

/** The node of the graph a Place of the town stands at. */
export function nodeOfPlace(town: PublishedCity, placeId: string): number {
  const index = town.places.findIndex((place) => place.placeId === placeId);
  if (index === -1) throw new Error(`The town has no Place "${placeId}".`);
  return STREET_NODES + index;
}

/** A point on the street of the town, `meters` east of its first node. */
export function onTheStreet(meters: number): { latitude: number; longitude: number } {
  return {
    latitude: STREET_LATITUDE,
    longitude: STREET_LONGITUDE + (meters / 100) * HUNDRED_METERS,
  };
}

/**
 * The places module, replaced through its interface: it publishes what a test
 * tells it to, and counts how often the files of a version were asked for.
 */
export class PlacesDouble implements PlacesApi {
  published: PublishedCity | null;
  /** Versions published before, still kept, by identifier. */
  readonly earlier = new Map<string, PublishedCity>();
  cityReads = 0;
  /** How often a version was asked for by its identifier. */
  versionReads = 0;
  /** Runs when the published version is asked for by its identifier alone. */
  onVersionAsked: (() => void) | null = null;

  constructor(published: PublishedCity | null = publishedTown()) {
    this.published = published;
  }

  publishedCityVersion(cityId: string): Promise<CityVersionRef | null> {
    this.onVersionAsked?.();
    const manifest = this.published?.manifest;
    return Promise.resolve(
      manifest?.cityId === cityId ? { cityId, versionId: manifest.versionId } : null,
    );
  }

  cityTimeZone(cityId: string): Promise<string | null> {
    const manifest = this.published?.manifest;
    return Promise.resolve(manifest?.cityId === cityId ? manifest.timeZone : null);
  }

  publishedCity(cityId: string, travelMode: string): Promise<PublishedCity | null> {
    this.cityReads += 1;
    const published = this.published;
    return Promise.resolve(
      published?.manifest.cityId === cityId && travelMode === 'foot' ? published : null,
    );
  }

  /** Publishes another version, keeping the one in force among the earlier ones. */
  publish(next: PublishedCity): void {
    if (this.published !== null)
      this.earlier.set(this.published.manifest.versionId, this.published);
    this.published = next;
  }

  cityVersion(
    cityId: string,
    versionId: string,
    travelMode: string,
  ): Promise<PublishedCity | null> {
    this.versionReads += 1;
    const found =
      this.published?.manifest.versionId === versionId
        ? this.published
        : this.earlier.get(versionId);
    return Promise.resolve(
      found?.manifest.cityId === cityId && travelMode === 'foot' ? found : null,
    );
  }
}

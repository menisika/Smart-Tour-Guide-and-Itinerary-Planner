/**
 * A published version of a city's data (ADR-0010, point 4; ADR-0009, points 4
 * and 9): an immutable set of blobs — the Places with their resolved opening
 * intervals and scores, the pedestrian graph, the coordinates of its nodes,
 * the sparse matrix of walking times, the base map — named by a manifest.
 *
 * A version never changes. Building the same inputs again gives the same
 * identifier and the same bytes; any changed input gives another version, and
 * a Route planned on an old one can be planned on it again (`NFR-2`).
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import {
  boundarySchema,
  geoPointSchema,
  hoursConfidenceSchema,
  placeKindRoleSchema,
  placeThemeScoreSchema,
} from './places.ts';
import {
  candidateFlagsSchema,
  openingIntervalSchema,
  placeExperienceSchema,
  placeStatusSchema,
  travelModeSchema,
} from './planning.ts';

const identifierSchema = z.string().min(1).max(128);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'a lower-case hexadecimal SHA-256');

// ── Blobs and the manifest ──────────────────────────────────────────────────

/**
 * One file of a version: an object of the store, named by the hash of its
 * content (ADR-0010, point 5), so that it is written once and never replaced.
 */
export const cityBlobSchema = z
  .strictObject({
    bucket: z.enum(['public', 'private']),
    key: z.string().min(1).max(512),
    sha256: sha256Schema,
    /** Size in bytes. */
    size: z.int().min(0),
    mediaType: z.string().min(1).max(128),
  })
  .readonly();
export type CityBlob = z.infer<typeof cityBlobSchema>;

/**
 * What a Travel Mode travels on: the graph, where its nodes are, and the
 * times between the Places. The graph and the matrix are the two binary
 * files of `packages/routing`; the nodes are a file of their own because no
 * coordinate may enter `routing` (`docs/development.md`).
 */
export const cityNetworkSchema = z
  .strictObject({
    travelMode: travelModeSchema,
    graph: cityBlobSchema,
    nodes: cityBlobSchema,
    matrix: cityBlobSchema,
    /** Pairs of Places farther apart than this are not in the matrix. */
    cutOffSeconds: z.int().min(1),
  })
  .readonly();
export type CityNetwork = z.infer<typeof cityNetworkSchema>;

/** The base map of the city: one archive in the public bucket, read by range requests. */
export const cityMapSchema = z
  .strictObject({
    archive: cityBlobSchema,
    /** Who the map data is by; shown wherever the map is (ADR-0008, point 7). */
    attribution: z.string().min(1).max(512),
  })
  .readonly();
export type CityMap = z.infer<typeof cityMapSchema>;

/** The manifest of a version: everything it consists of, by hash. */
export const cityVersionManifestSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    cityId: identifierSchema,
    /**
     * A function of everything below: the same inputs give the same
     * identifier, and any other input gives another.
     */
    versionId: identifierSchema,
    /** An IANA time zone name: instants of the version are displayed in it. */
    timeZone: z.string().min(1).max(64),
    /** The days the opening intervals are resolved for (ADR-0029, point 2). */
    horizon: z.strictObject({ firstDay: z.iso.date(), days: z.int().min(1) }).readonly(),
    /** The Places of the version, in the order that numbers them in every matrix. */
    places: cityBlobSchema,
    placeCount: z.int().min(0),
    /** One entry per Travel Mode that is built; only `foot` before S4. */
    networks: z
      .array(cityNetworkSchema)
      .min(1)
      .refine(
        (networks) =>
          new Set(networks.map((network) => network.travelMode)).size === networks.length,
        'A Travel Mode has one network.',
      )
      .readonly(),
    map: cityMapSchema,
    /** What scored the Places: the versions of the models, or of the fallback rule. */
    scoreVersions: z.array(identifierSchema).readonly(),
  })
  .readonly();
export type CityVersionManifest = z.infer<typeof cityVersionManifestSchema>;

// ── The Places of a version ─────────────────────────────────────────────────

/**
 * A Place as a version holds it: what planning, the map and a list need, and
 * nothing that is only the base's. A version holds routable Places only — no
 * hidden Place, no Venue a Curator has not selected, no nested Place that is
 * no stop.
 */
export const cityVersionPlaceSchema = z
  .strictObject({
    placeId: identifierSchema,
    kindId: identifierSchema,
    /** What a Place of this kind may be in a Route. */
    role: placeKindRoleSchema,
    /** True for a kind that Routes leave out unless the request asks for it (`PLC-5`). */
    excludedByDefault: z.boolean(),
    experience: placeExperienceSchema,
    status: placeStatusSchema,
    /** Time a visit usually takes at normal pace. */
    visitSeconds: z.int().min(0),
    manual: z.boolean(),
    location: geoPointSchema,
    names: z
      .array(z.strictObject({ locale: localeCodeSchema, name: z.string().min(1).max(512) }))
      .min(1),
    /** The confidence of the Place's own hours (`PLC-4`). */
    hoursConfidence: hoursConfidenceSchema,
    /**
     * When the Place and every Territory above it with known hours are open,
     * within the horizon; `null` when nothing is known to bound a visit. A
     * Place with unknown hours inside a Territory with known ones has both.
     */
    intervals: z.array(openingIntervalSchema).nullable(),
    /** What the Dealbreakers read. */
    flags: candidateFlagsSchema,
    themeScores: z.array(placeThemeScoreSchema),
    /** The popularity value as it is, not cut to a quarter (ADR-0015, point 7). */
    popularity: z.int().min(0),
    /** The day the Place was last checked, `null` when it never was (`RTE-12`). */
    lastCheckedOn: z.iso.date().nullable(),
  })
  .readonly();
export type CityVersionPlace = z.infer<typeof cityVersionPlaceSchema>;

/** The content of the `places` blob of a version. */
export const cityVersionPlacesSchema = z.array(cityVersionPlaceSchema).readonly();

// ── What a client reads of a published city ─────────────────────────────────

/** A city a person can ask for a Route in, or will be able to. */
export const cityListingSchema = z.strictObject({
  cityId: identifierSchema,
  regionId: identifierSchema,
  timeZone: z.string().min(1).max(64),
  languages: z.array(localeCodeSchema).min(1),
  boundary: boundarySchema,
  /** The published version, or `null` while the city has none. */
  versionId: identifierSchema.nullable(),
  areas: z.array(z.strictObject({ areaId: identifierSchema, boundary: boundarySchema })),
});
export type CityListing = z.infer<typeof cityListingSchema>;

export const cityListSchema = z.strictObject({ cities: z.array(cityListingSchema) });
export type CityList = z.infer<typeof cityListSchema>;

/** Where the map of a city is, for the one map component (ADR-0008, point 3). */
export const cityMapAddressSchema = z.strictObject({
  cityId: identifierSchema,
  versionId: identifierSchema,
  /** The address of the archive in the public bucket; read by range requests. */
  archiveUrl: z.url(),
  attribution: z.string().min(1).max(512),
});
export type CityMapAddress = z.infer<typeof cityMapAddressSchema>;

/** A Place as a map and a list show it. */
export const nearbyPlaceSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  role: placeKindRoleSchema,
  experience: placeExperienceSchema,
  status: placeStatusSchema,
  location: geoPointSchema,
  names: z.array(z.strictObject({ locale: localeCodeSchema, name: z.string().min(1).max(512) })),
  /** Straight distance from the point asked about, in whole metres. */
  distanceMeters: z.int().min(0),
});
export type NearbyPlace = z.infer<typeof nearbyPlaceSchema>;

export const nearbyPlacesSchema = z.strictObject({
  cityId: identifierSchema,
  versionId: identifierSchema,
  /** Nearest first; ties by Place identifier. */
  places: z.array(nearbyPlaceSchema),
});
export type NearbyPlaces = z.infer<typeof nearbyPlacesSchema>;

/** The most Places one answer of "near a point" holds. */
export const MAX_NEARBY_PLACES = 200;
/** The widest circle "near a point" may ask about. */
export const MAX_NEARBY_RADIUS_METERS = 5000;

/** The codes the endpoints of the places module answer with. */
export const placesErrorCodes = [
  /** The base holds no city with this identifier. */
  'places.city-unknown',
  /** The city exists and has no published version yet. */
  'places.city-not-published',
] as const;
export type PlacesErrorCode = (typeof placesErrorCodes)[number];

/**
 * Saved Routes: the versions of a Route, the personal collection, and the
 * three journal entries that change them (`EDT-6`, `EDT-8`, `ACC-2`;
 * ADR-0017, points 1 and 4; specification §3.4 and §4.6).
 *
 * A Route and each of its versions are named by identifiers created on the
 * device that made them, so that the same action sent twice — through the
 * journal on a phone, straight to the server on the web — is recognised and
 * changes nothing the second time.
 *
 * The entries hold no field that can hold a coordinate: a saved option is
 * named by the stored request it came from, and the server takes the Route,
 * its walking lines and its request parameters from what it stored. A
 * version as it is read back holds them all, coordinates included, because a
 * map needs them.
 */
import { z } from 'zod';

import {
  editResultSchema,
  entryEditSchema,
  routeChangeSchema,
  type RouteEdited,
} from './planning-editing.ts';
import {
  routeEditGroundSchema,
  routePlaceSchema,
  routeRequestSchema,
  walkingLineSchema,
} from './planning-wire.ts';
import {
  plannedRouteSchema,
  planningVersionsSchema,
  routeCharacterSchema,
  routeOriginSchema,
  routeViolationSchema,
  travelModeSchema,
} from './planning.ts';

const identifierSchema = z.string().min(1).max(128);

/** An instant: whole seconds since the Unix epoch. */
const instantSchema = z.int().min(0);

// ── Identifiers and names ───────────────────────────────────────────────────

/** A Route, named by the device that saved it first (a UUID). */
export const routeIdSchema = z.uuid();

/** A version of a Route, named by the device that made it (a UUID). */
export const routeVersionIdSchema = z.uuid();

/** The longest name a person may give a Route. A starting value. */
export const MAX_ROUTE_NAME_LENGTH = 100;

/**
 * A name a person gave a Route (`EDT-6`): one line of text that neither
 * begins nor ends with a space. A Route the person has not named has no name
 * (`null` where a name stands), and each client shows a name made of the
 * Route itself, in the language of its interface.
 */
export const routeNameSchema = z
  .string()
  .min(1)
  .max(MAX_ROUTE_NAME_LENGTH)
  .refine(
    (name) => name.trim() === name && !/\p{Cc}/u.test(name),
    'A name is one line that neither begins nor ends with a space.',
  );
export type RouteName = z.infer<typeof routeNameSchema>;

// ── A version of a Route ────────────────────────────────────────────────────

/**
 * One version of a Route (`EDT-8`; §3.4): what a saved Route opens as, on
 * the device with no network (`ACC-2`) and on any device of the person
 * through the API. The device that saves an offered option builds it from
 * the answer it was offered in; the server builds the same from the request
 * it stored.
 *
 * The "edited by hand" mark is `route.origin`: `planner` for a Route as the
 * planner made it and the verifier accepted it, `edited` for one a person
 * changed (`EDT-1`), whose broken constraints are `violations`.
 */
export const routeVersionSchema = z
  .strictObject({
    routeId: routeIdSchema,
    versionId: routeVersionIdSchema,
    /** The version this one was made from; `null` for the first version of the Route. */
    parentVersionId: routeVersionIdSchema.nullable(),
    /**
     * When the version was made, by the clock of the device that made it.
     * The current version is chosen by it ({@link currentRouteVersion}).
     */
    createdAt: instantSchema,
    /**
     * The stored Route request the version's parameters come from: the
     * request of the option that was saved. A version made from another one
     * keeps the request of its parent.
     */
    requestId: z.uuid(),
    /** What the person asked for: the request parameters a Route keeps, so that it can be explained and rebuilt (§3.4). */
    request: routeRequestSchema,
    /** The data versions the Route was planned on (`NFR-2`). */
    versions: planningVersionsSchema,
    /**
     * When the status and the hours of its Places were last checked, in whole
     * seconds since the Unix epoch (`RTE-12`).
     */
    checkedAt: instantSchema,
    /** The stops in order with their times and the legs between them; `origin` is the "edited by hand" mark. */
    route: plannedRouteSchema,
    /**
     * The walking line of each leg, in the order of the legs (`RTE-19`).
     * `null` for a leg the server has not drawn yet — one made by an edit
     * without a network, which a map draws straight until the server's line
     * arrives (ADR-0009, point 5). A version made from an offered option has
     * every line.
     */
    legLines: z.array(walkingLineSchema.nullable()).min(1),
    /** What the version breaks (`EDT-1`), in the order the verifier gives; empty for a version the planner made. */
    violations: z.array(routeViolationSchema),
    /**
     * The Places the stops name and those the Breaks are taken at, in
     * ascending order of identifier, as a map and a list show them.
     */
    places: z.array(routePlaceSchema),
    /** Where each Break of the version is taken, in ascending order of `breakId`. */
    breaks: z.array(z.strictObject({ breakId: identifierSchema, placeId: identifierSchema })),
    /**
     * What edits of the version are computed with (`routeEditGroundSchema`):
     * its problem data and the travel times among its stops, a few spare
     * Places and its start and finish, with which removing, moving, pinning
     * and replacing a Place are computed on the device and in the browser
     * without a network (ADR-0009, point 5, as amended on 6 December 2026).
     * A version saved before S1.2-02 has none, and the server fills it in on
     * its first edit.
     */
    travel: routeEditGroundSchema.optional(),
    /**
     * What the version changed in its parent, as one line of the history of
     * the Route (`EDT-8`); absent for a version made from an option the
     * server offered.
     */
    change: routeChangeSchema.optional(),
  })
  .refine((version) => version.legLines.length === version.route.legs.length, {
    path: ['legLines'],
    error: 'Every leg of the Route has its place in the list of lines.',
  })
  .refine((version) => version.route.origin === 'edited' || version.violations.length === 0, {
    path: ['violations'],
    error: 'A Route the planner made breaks nothing (`RTE-6`).',
  })
  .refine(
    (version) => {
      if (version.travel === undefined) return true;
      const known = new Set(
        version.travel.problem.candidates.map((candidate) =>
          candidate.type === 'place' ? `place:${candidate.placeId}` : `break:${candidate.breakId}`,
        ),
      );
      return version.route.stops.every((stop) =>
        known.has(stop.type === 'place' ? `place:${stop.placeId}` : `break:${stop.breakId}`),
      );
    },
    {
      path: ['travel', 'problem', 'candidates'],
      error: 'Every stop of the Route is a candidate of what its edits are computed with.',
    },
  );
export type RouteVersion = z.infer<typeof routeVersionSchema>;

/**
 * The version an edit makes of `parent` (`EDT-8`; ADR-0017, point 4): the
 * Route as the edit leaves it, with the request, the stored request and the
 * data versions of its parent — or, for an edit that moved the Route onto
 * another version of the city, a rebuild, those it was computed with. The
 * device that made the edit and the server that replays it make it alike.
 */
export function editedVersionOf(
  parent: RouteVersion,
  edited: RouteEdited,
  made: { readonly versionId: string; readonly createdAt: number; readonly checkedAt?: number },
): RouteVersion {
  return {
    routeId: parent.routeId,
    versionId: made.versionId,
    parentVersionId: parent.versionId,
    createdAt: made.createdAt,
    requestId: parent.requestId,
    request: parent.request,
    // A rebuild moves the Route onto the version of the city it was planned on (S1.3-07).
    versions: edited.versions ?? parent.versions,
    checkedAt: made.checkedAt ?? parent.checkedAt,
    route: edited.route,
    legLines: [...edited.legLines],
    violations: [...edited.violations],
    places: [...edited.places],
    breaks: [...edited.breaks],
    travel: edited.travel,
    change: edited.change,
  };
}

/** What the collection shows of a version without opening it. */
export const routeVersionSummarySchema = z.strictObject({
  versionId: routeVersionIdSchema,
  parentVersionId: routeVersionIdSchema.nullable(),
  createdAt: instantSchema,
  cityId: identifierSchema,
  travelMode: travelModeSchema,
  character: routeCharacterSchema,
  /** When the Party leaves the start and reaches the finish, in whole seconds since the Unix epoch. */
  startAt: instantSchema,
  finishAt: instantSchema,
  /** The stops that are Places; a Break is not counted. */
  placeCount: z.int().min(0),
  /** The "edited by hand" mark of the version: its `route.origin`. */
  origin: routeOriginSchema,
  violationCount: z.int().min(0),
});
export type RouteVersionSummary = z.infer<typeof routeVersionSummarySchema>;

/**
 * Where a version stands among the versions of its Route: what the current
 * version is chosen by.
 */
export interface RouteVersionLineage {
  readonly versionId: string;
  readonly parentVersionId: string | null;
  readonly createdAt: number;
}

/**
 * The current version of a Route (ADR-0017, point 4; `EDT-8`): of the
 * versions no other version names as its parent, the one made last; of two
 * made in the same second, the one whose identifier sorts last. `null` when
 * there is none.
 *
 * Versions are never overwritten. When two devices of one person diverge from
 * the same version, both are kept and the later becomes current; a version
 * that another one was made from is never current, whatever the clocks of the
 * devices said. The device and the server apply this same rule.
 */
export function currentRouteVersion<Version extends RouteVersionLineage>(
  versions: readonly Version[],
): Version | null {
  const parents = new Set(versions.map((version) => version.parentVersionId));
  let current: Version | null = null;
  for (const version of versions) {
    if (parents.has(version.versionId)) continue;
    if (
      current === null ||
      version.createdAt > current.createdAt ||
      (version.createdAt === current.createdAt && version.versionId > current.versionId)
    ) {
      current = version;
    }
  }
  return current;
}

// ── The collection ──────────────────────────────────────────────────────────

/** A Route of the personal collection (`EDT-6`). */
export const savedRouteSchema = z.strictObject({
  routeId: routeIdSchema,
  /** The name the person gave it; `null` for a Route the person has not named. */
  name: routeNameSchema.nullable(),
  /** When it was saved: when its first version was made. */
  savedAt: instantSchema,
  /** The version it opens as ({@link currentRouteVersion}). */
  currentVersion: routeVersionSummarySchema,
});
export type SavedRoute = z.infer<typeof savedRouteSchema>;

/**
 * The personal collection, the Route saved last first. A deleted Route is not
 * in it; its versions stay readable.
 */
export const savedRoutesSchema = z.strictObject({ routes: z.array(savedRouteSchema) });
export type SavedRoutes = z.infer<typeof savedRoutesSchema>;

// ── The entries that change saved Routes ────────────────────────────────────

/**
 * The stream every entry about saved Routes travels in, so that the server
 * applies them in the order they were made on the device: a Route is saved
 * before it is renamed, and a version before the version made from it.
 */
export const ROUTES_JOURNAL_STREAM = 'routes';

/** The types of the entries about saved Routes. */
export const routeEntryTypes = [
  'route.version-created',
  'route.version-edited',
  'route.renamed',
  'route.deleted',
  'route.copied',
] as const;
export type RouteEntryType = (typeof routeEntryTypes)[number];

/**
 * "Route version created", version 1: a version made from an option the
 * server offered — the option the person picked, saved to the collection, or
 * the option of a request made from a saved Route.
 *
 * - Without a parent it saves a new Route: the Route is created with this
 *   version and added to the person's collection.
 * - With a parent it adds a version to a Route of the person; the parent is a
 *   version of the same Route.
 * - The same `versionId` applied again changes nothing.
 *
 * The server builds the version (`routeVersionSchema`) from the request it
 * stored under `requestId` and the option numbered `optionNumber` of it. A
 * version a person edited is "Route version edited".
 */
export const routeVersionCreatedV1Schema = z.strictObject({
  routeId: routeIdSchema,
  versionId: routeVersionIdSchema,
  parentVersionId: routeVersionIdSchema.nullable(),
  createdAt: instantSchema,
  /** The stored Route request the option was offered in (`RouteResponse.requestId`). */
  requestId: z.uuid(),
  /** Which option of that request. */
  optionNumber: z.int().min(0),
});
export type RouteVersionCreatedV1 = z.infer<typeof routeVersionCreatedV1Schema>;

/**
 * "Route version edited", version 1 (`EDT-1…5`, `EDT-8`): a version a person
 * made of another one by an edit (`planning-editing.ts`).
 *
 * - An edit computed on the device — remove, move, pin, unpin, replace —
 *   names its operation and its arguments as Place identifiers and positions.
 *   The server replays it with the same editing code on the parent version,
 *   and refuses the entry when it reaches another Route than `result`
 *   (`planning.route-edit-mismatch`).
 * - An edit the server computed — add from the map, a Custom Place, rebuild
 *   around the pinned Places — is adopted by the identifier the server kept
 *   it under (`op: 'adopt'`), so that the point of a Custom Place never
 *   travels in the journal. The server refuses one it did not compute, or
 *   computed on another parent (`planning.route-edit-unknown`).
 * - The parent is a version of the same Route of the person; the same
 *   `versionId` applied again changes nothing.
 *
 * Like every entry, it has no field that can hold a coordinate.
 */
export const routeVersionEditedV1Schema = z.strictObject({
  routeId: routeIdSchema,
  versionId: routeVersionIdSchema,
  parentVersionId: routeVersionIdSchema,
  createdAt: instantSchema,
  edit: entryEditSchema,
  /** The stops and the arrival at the finish the device found the edit to give. */
  result: editResultSchema,
});
export type RouteVersionEditedV1 = z.infer<typeof routeVersionEditedV1Schema>;

/**
 * "Route renamed", version 1 (`EDT-6`). The name with the latest `renamedAt`
 * stands, whatever order renames arrive in; a rename as late as the name it
 * meets replaces it, so the later of two renames made in one second on one
 * device wins. Renaming a deleted Route changes its name and leaves it out of
 * the collection.
 */
export const routeRenamedV1Schema = z.strictObject({
  routeId: routeIdSchema,
  /** The new name; `null` takes the name away, and the Route is shown by a name made of itself. */
  name: routeNameSchema.nullable(),
  /** When the person renamed it, in whole seconds since the Unix epoch. */
  renamedAt: instantSchema,
});
export type RouteRenamedV1 = z.infer<typeof routeRenamedV1Schema>;

/**
 * "Route deleted", version 1 (`EDT-6`): the Route leaves the person's
 * collection. Its versions are kept, and so are the Outings that used it and
 * the versions they are bound to (§4.6). A deleted Route stays deleted: a
 * version or a rename that arrives after it is kept and does not bring the
 * Route back. Deleting it again changes nothing.
 */
export const routeDeletedV1Schema = z.strictObject({
  routeId: routeIdSchema,
  /** When the person deleted it, in whole seconds since the Unix epoch. */
  deletedAt: instantSchema,
});
export type RouteDeletedV1 = z.infer<typeof routeDeletedV1Schema>;

/**
 * "Route copied", version 1 (`CAT-1`): the person took a copy of a Route
 * someone shared by the link of its Route Page (`EDT-7`). The copy is a new
 * Route of the person's collection with one version, made from the version
 * the page showed (`sourceVersionId`) by `copiedVersionOf` of
 * `route-pages.ts` — on the device that took it and, the same way, on the
 * server. It shares nothing with the original after that: a later edit or the
 * deletion of either leaves the other as it is.
 *
 * A version's request belongs to the person who asked for it, so the copy
 * gets a request of its own, made of the Route alone and kept under
 * `requestId`, an identifier the device chose. The same `versionId` applied
 * again changes nothing. Like every entry it holds no coordinate.
 */
export const routeCopiedV1Schema = z.strictObject({
  routeId: routeIdSchema,
  versionId: routeVersionIdSchema,
  /** The identifier the request of the copy is kept under. */
  requestId: z.uuid(),
  createdAt: instantSchema,
  /** The Route Page the copy was taken from. */
  pageId: z.uuid(),
  /** The version of the shared Route the page showed. */
  sourceVersionId: routeVersionIdSchema,
});
export type RouteCopiedV1 = z.infer<typeof routeCopiedV1Schema>;

/**
 * An entry about saved Routes as a client writes it today: its type, its
 * version and its payload. A phone puts it in the envelope of the journal
 * (`journal.ts`) in {@link ROUTES_JOURNAL_STREAM}; the web build sends it as
 * it is to `POST /api/routes/actions`, and the server applies both the same
 * way. When an entry gets a version 2, a client writes that one and the
 * server still accepts version 1 (ADR-0025, point 3).
 */
export const routeEntrySchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('route.version-created'),
    version: z.literal(1),
    payload: routeVersionCreatedV1Schema,
  }),
  z.strictObject({
    type: z.literal('route.version-edited'),
    version: z.literal(1),
    payload: routeVersionEditedV1Schema,
  }),
  z.strictObject({
    type: z.literal('route.renamed'),
    version: z.literal(1),
    payload: routeRenamedV1Schema,
  }),
  z.strictObject({
    type: z.literal('route.deleted'),
    version: z.literal(1),
    payload: routeDeletedV1Schema,
  }),
  z.strictObject({
    type: z.literal('route.copied'),
    version: z.literal(1),
    payload: routeCopiedV1Schema,
  }),
]);
export type RouteEntry = z.infer<typeof routeEntrySchema>;

/**
 * How the web build's Route action is answered: the Route as the collection
 * now holds it, or `null` when it is not in the collection — it was deleted.
 */
export const routeActionAnswerSchema = z.strictObject({ route: savedRouteSchema.nullable() });
export type RouteActionAnswer = z.infer<typeof routeActionAnswerSchema>;

// ── Error codes ─────────────────────────────────────────────────────────────

/**
 * The codes the endpoints of saved Routes answer with, and with which the
 * journal intake refuses an entry about saved Routes it cannot apply. A Route
 * or a version of another person is answered as one that does not exist.
 */
export const savedRouteErrorCodes = [
  /** No Route of this person has this identifier. */
  'planning.route-unknown',
  /** No version of this Route of this person has this identifier: the one asked for, or the parent an entry names. */
  'planning.route-version-unknown',
  /** The stored Route request a saved option names does not exist, or offered no option of that number. */
  'planning.route-request-unknown',
  /**
   * A copy names a Route Page or a version of it that does not exist, or an
   * identifier for its request that is already taken (`CAT-1`).
   */
  'planning.route-copy-invalid',
] as const;
export type SavedRouteErrorCode = (typeof savedRouteErrorCodes)[number];

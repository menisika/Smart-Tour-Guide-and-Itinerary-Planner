import { z } from 'zod';

import {
  cityListSchema,
  cityMapAddressSchema,
  MAX_NEARBY_PLACES,
  MAX_NEARBY_RADIUS_METERS,
  nearbyPlacesSchema,
} from './city-version.ts';
import { compatibilityReportSchema } from './compatibility.ts';
import type { ErrorCode } from './errors.ts';
import { healthReportSchema, livenessReportSchema } from './health.ts';
import { journalAcknowledgementSchema, journalBatchSchema } from './journal.ts';
import { geoPointSchema } from './places.ts';
import { planningErrorCodes } from './planning.ts';
import {
  routeEditAnswerSchema,
  routeEditErrorCodes,
  routeEditRequestSchema,
} from './planning-editing.ts';
import { routeRequestSchema, routeResponseSchema } from './planning-wire.ts';
import {
  routePageAddressSchema,
  routePageErrorCodes,
  routePageIdSchema,
  sharedRouteSchema,
} from './route-pages.ts';
import { routeRunListSchema, routeRunSchema } from './route-runs.ts';
import {
  routeActionAnswerSchema,
  routeEntrySchema,
  routeIdSchema,
  routeVersionIdSchema,
  routeVersionSchema,
  savedRouteErrorCodes,
  savedRoutesSchema,
} from './saved-routes.ts';

/**
 * The endpoints of the API, each defined once (ADR-0025, point 2). The API
 * binds a route to its definition and validates against it at the boundary;
 * clients take the path and the types from it; the OpenAPI document is
 * generated from this list (`pnpm openapi`).
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Parts of an HTTP request that are named values: the parameters of the path
 * and of the query. Each is a strict object of strings, because that is what
 * arrives; a schema may coerce.
 */
type NamedValues = z.ZodObject;

/**
 * Who may call an endpoint (ADR-0019; ADR-0028, point 5):
 *
 * - `public` — anyone, with or without a token. Opening pages and reading
 *   public data never needs one, and neither does asking for a Route: a Guest
 *   has no user until the first action the server must remember.
 * - `person` — a person, Guest or User: the request carries a token of
 *   Firebase Authentication, and without a valid one it is answered with
 *   `access.unauthenticated`.
 * - `internal` — a person with an internal role (`ACC-7…9`); anything else is
 *   refused with `access.refused` and logged.
 *
 * The token travels in the header {@link AUTHORIZATION_HEADER} as
 * `Bearer <token>`. A token that is sent is verified whatever the endpoint:
 * a forged or expired one is refused on a public endpoint too.
 */
export const endpointAccesses = ['public', 'person', 'internal'] as const;
export type EndpointAccess = (typeof endpointAccesses)[number];

/** The header a request carries its token in: `Bearer <Firebase ID token>`. */
export const AUTHORIZATION_HEADER = 'Authorization';
export const AUTHORIZATION_SCHEME = 'Bearer';

export interface Endpoint<
  Params extends NamedValues = NamedValues,
  Query extends NamedValues = NamedValues,
  Body extends z.ZodType = z.ZodType,
  Response extends z.ZodType = z.ZodType,
> {
  /** A name for people and for the operation of the OpenAPI document. */
  readonly operationId: string;
  readonly method: HttpMethod;
  /** The full path, with parameters as `:name`: `/api/routes/:routeId`. */
  readonly path: string;
  readonly summary: string;
  readonly params: Params;
  /** Strict: a parameter the endpoint does not know is a validation error. */
  readonly query: Query;
  /** `null` for an endpoint that takes no body. */
  readonly body: Body | null;
  /** The answer when all goes well. */
  readonly response: Response;
  /** Status of that answer. */
  readonly status: number;
  /** The codes of the error envelope this endpoint answers with besides the general ones. */
  readonly errors: readonly ErrorCode[];
  /**
   * Whether the client must state its version. Only what is not a client's
   * request to a JSON endpoint is exempt: the health checks, the hourly
   * trigger, pages rendered on the server and link previews (ADR-0025,
   * point 4). Every exemption is listed in `docs/development.md`.
   */
  readonly clientVersion: 'required' | 'exempt';
  /** Who may call it. */
  readonly access: EndpointAccess;
}

interface EndpointDefinition<
  Params extends NamedValues,
  Query extends NamedValues,
  Body extends z.ZodType,
  Response extends z.ZodType,
> {
  readonly operationId: string;
  readonly method: HttpMethod;
  readonly path: string;
  readonly summary: string;
  readonly params?: Params;
  readonly query?: Query;
  readonly body?: Body;
  readonly response: Response;
  readonly status?: number;
  readonly errors?: readonly ErrorCode[];
  readonly clientVersion?: 'required' | 'exempt';
  readonly access?: EndpointAccess;
}

const nothing = z.strictObject({});

/** Fills what an endpoint leaves out: no parameters, no query, no body, `200`, version required, public. */
export function defineEndpoint<
  Params extends NamedValues = typeof nothing,
  Query extends NamedValues = typeof nothing,
  Body extends z.ZodType = z.ZodNever,
  Response extends z.ZodType = z.ZodType,
>(
  definition: EndpointDefinition<Params, Query, Body, Response>,
): Endpoint<Params, Query, Body, Response> {
  return {
    operationId: definition.operationId,
    method: definition.method,
    path: definition.path,
    summary: definition.summary,
    params: definition.params ?? (nothing as unknown as Params),
    query: definition.query ?? (nothing as unknown as Query),
    body: definition.body ?? null,
    response: definition.response,
    status: definition.status ?? 200,
    errors: definition.errors ?? [],
    clientVersion: definition.clientVersion ?? 'required',
    access: definition.access ?? 'public',
  };
}

export type ParamsOf<E extends Endpoint> = z.infer<E['params']>;
export type QueryOf<E extends Endpoint> = z.infer<E['query']>;
/** `never` for an endpoint without a body. */
export type BodyOf<E extends Endpoint> = z.infer<NonNullable<E['body']>>;
export type ResponseOf<E extends Endpoint> = z.infer<E['response']>;

// ── The endpoints ───────────────────────────────────────────────────────────

export const healthEndpoint = defineEndpoint({
  operationId: 'health',
  method: 'GET',
  path: '/health',
  summary:
    'The state of the database and of PostGIS. Answers 503 with the same report when they are not ready. Queries the database, so it is never called on a timer.',
  // Probes of the platform may add what they like; nothing is read from the query.
  query: z.object({}),
  response: healthReportSchema,
  clientVersion: 'exempt',
});

export const livenessEndpoint = defineEndpoint({
  operationId: 'liveness',
  method: 'GET',
  path: '/health/live',
  summary: 'The process is up. Touches nothing: this is what probes call.',
  query: z.object({}),
  response: livenessReportSchema,
  clientVersion: 'exempt',
});

export const compatibilityEndpoint = defineEndpoint({
  operationId: 'compatibility',
  method: 'GET',
  path: '/api/compatibility',
  summary:
    'The oldest version of each client the API still serves. A client asks once when it starts; a client that is too old gets client.update-required.',
  response: compatibilityReportSchema,
});

// What a client reads of a published city (S1.1-06). None of them needs a
// token: the base of Places is public data.

const cityParams = z.strictObject({ cityId: z.string().min(1).max(128) });

export const citiesEndpoint = defineEndpoint({
  operationId: 'cities',
  method: 'GET',
  path: '/api/cities',
  summary:
    'The cities of the base with their areas, and for each the published version of its data, if it has one.',
  response: cityListSchema,
});

export const cityMapEndpoint = defineEndpoint({
  operationId: 'cityMap',
  method: 'GET',
  path: '/api/cities/:cityId/map',
  summary:
    'Where the base map of the published version of a city is: an archive in the public bucket, read by range requests, with its attribution.',
  params: cityParams,
  response: cityMapAddressSchema,
  errors: ['places.city-unknown', 'places.city-not-published'],
});

/**
 * The Places of a city near a point. The point travels in the body, never in
 * the address, so that no coordinate is left in a log of requests; it is the
 * middle of what a map shows or a point a person picked, and a client sends
 * nothing finer than the cell of invariant 8 for a point taken from a
 * person's position.
 */
export const placesNearEndpoint = defineEndpoint({
  operationId: 'placesNear',
  method: 'POST',
  path: '/api/cities/:cityId/places/near',
  summary:
    'The Places of the published version of a city within a circle, nearest first, with what a map and a list show of them.',
  params: cityParams,
  body: z.strictObject({
    point: geoPointSchema,
    radiusMeters: z.int().min(1).max(MAX_NEARBY_RADIUS_METERS),
    limit: z.int().min(1).max(MAX_NEARBY_PLACES),
  }),
  response: nearbyPlacesSchema,
  errors: ['places.city-unknown', 'places.city-not-published'],
});

/**
 * A Route request (`RTE-1`): the first options of the request for option
 * number 0, and one further option for any other number (`RTE-8`).
 *
 * It needs no token: a Route asked for is not yet a Route kept, and a Guest
 * has no user until the first action the server must remember (ADR-0019,
 * point 1). It is a costly request and is counted (ADR-0028, point 3) — by
 * the person's identifier when a token is sent, by the coarse network address
 * otherwise.
 */
export const routeRequestEndpoint = defineEndpoint({
  operationId: 'requestRoutes',
  method: 'POST',
  path: '/api/routes/requests',
  summary:
    'Plans Routes for a request: two or three verified options of distinct character for option number 0, one further option for another number — each with the walking line of every leg — or the statement that nothing fits, with what to relax.',
  body: routeRequestSchema,
  response: routeResponseSchema,
  status: 201,
  errors: [...planningErrorCodes, 'request.too-many', 'server.busy'],
});

// The journal and saved Routes (S1.2-01). Each is a remembered action or
// reads one, so each needs the token of a person: the client makes the Guest
// before its first save (ADR-0019, point 1).

/**
 * The journal intake (ADR-0017, point 2). Per device and stream the server
 * applies the entries above its high-water mark in order, each stream in one
 * transaction with advancing the mark, and acknowledges where every stream of
 * the batch stands. An entry it cannot apply — a type with no handler yet, a
 * version it does not know, a payload that does not match — stops its stream
 * there and is named in the acknowledgement; the other streams go on. Sending
 * the same batch again changes nothing.
 */
export const journalEndpoint = defineEndpoint({
  operationId: 'sendJournal',
  method: 'POST',
  path: '/api/journal',
  summary:
    'Applies the entries of the journal of a device, in order per stream and exactly once, and answers where each stream of the batch stands: the last entry applied, and the entry a refusal stopped it at.',
  body: journalBatchSchema,
  response: journalAcknowledgementSchema,
  access: 'person',
});

/** The personal collection (`EDT-6`), read when its screen gains focus (ADR-0017, point 5). */
export const savedRoutesEndpoint = defineEndpoint({
  operationId: 'savedRoutes',
  method: 'GET',
  path: '/api/routes',
  summary:
    "The person's saved Routes, the one saved last first, each with its name and a summary of its current version. A deleted Route is not among them.",
  response: savedRoutesSchema,
  access: 'person',
});

/** One version of a Route of the person, deleted or not (`EDT-8`). */
export const routeVersionEndpoint = defineEndpoint({
  operationId: 'routeVersion',
  method: 'GET',
  path: '/api/routes/:routeId/versions/:versionId',
  summary:
    'A version of a Route of the person: its request parameters, data versions, stops with their walking lines, the "edited by hand" mark and its violations. The versions of a deleted Route stay readable.',
  params: z.strictObject({ routeId: routeIdSchema, versionId: routeVersionIdSchema }),
  response: routeVersionSchema,
  errors: ['planning.route-version-unknown'],
  access: 'person',
});

/**
 * A Route action of the web build, which has no journal (the owner's decision
 * of 4 December 2026): the same entry a phone puts in its journal, sent
 * straight, applied the same way and as idempotently — the same action sent
 * again changes nothing.
 */
export const routeActionEndpoint = defineEndpoint({
  operationId: 'applyRouteAction',
  method: 'POST',
  path: '/api/routes/actions',
  summary:
    'Saves a Route or a new version of it, edits it, renames it or deletes it, as the entry of the journal for the same action does, and answers with the Route as the collection now holds it.',
  body: routeEntrySchema,
  response: routeActionAnswerSchema,
  errors: [...savedRouteErrorCodes, ...routeEditErrorCodes],
  access: 'person',
});

/**
 * An edit of a Route that needs the data of the city (`EDT-2`, `EDT-3`,
 * `EDT-5`; the owner's decision of 6 December 2026): a Place chosen on the
 * map, a Custom Place, rebuilding around the pinned Places — and any edit of
 * a version saved before versions carried what edits are computed with.
 *
 * It takes the version the edit is based on as the device holds it, and
 * answers with the Route as the edit leaves it and its violations, kept under
 * an identifier that the entry "Route version edited" adopts; nothing is kept
 * for the person until then. It needs no token, as a Route request does not,
 * and is counted as one (ADR-0028, point 3). The point of a Custom Place
 * travels in the body, never in the address.
 */
export const routeEditEndpoint = defineEndpoint({
  operationId: 'editRoute',
  method: 'POST',
  path: '/api/routes/edits',
  summary:
    'Computes an edit of a Route that needs the data of the city — a Place from the map, a Custom Place, a rebuild around the pinned Places — on the version it is based on, and answers with the edited Route and its violations under an identifier an entry of the journal adopts.',
  body: routeEditRequestSchema,
  response: routeEditAnswerSchema,
  status: 201,
  errors: [...planningErrorCodes, ...routeEditErrorCodes, 'request.too-many', 'server.busy'],
});

// Route Pages (`EDT-7`, `CAT-1`; S1.2-04).

/**
 * The address of the Route Page of a Route of the person: there once the
 * server holds the Route, so that a Route kept on a device and not yet
 * delivered has no link to share. A deleted Route has none either.
 */
export const routePageAddressEndpoint = defineEndpoint({
  operationId: 'routePageAddress',
  method: 'GET',
  path: '/api/routes/:routeId/page',
  summary:
    "The address of the Route Page of a Route of the person's collection, once the server holds the Route.",
  params: z.strictObject({ routeId: routeIdSchema }),
  response: routePageAddressSchema,
  errors: ['planning.route-unknown'],
  access: 'person',
});

/**
 * A Route as its Route Page shows it, to anyone with the link and without a
 * token: its current version without the request it was planned from, and
 * without a start or a finish taken from the person's position or the leg
 * that touches it (`RTE-19`; §4.6, rules).
 */
export const routePageEndpoint = defineEndpoint({
  operationId: 'routePage',
  method: 'GET',
  path: '/api/route-pages/:pageId',
  summary:
    'The current version of a shared Route as its Route Page shows it, with the date of its last edit: its stops, times, Places, walking line and Travel Mode, and nothing of the request it was planned from or of the position of the person who asked.',
  params: z.strictObject({ pageId: routePageIdSchema }),
  response: sharedRouteSchema,
  errors: [...routePageErrorCodes],
});

// Service endpoints: what a service page of the web application reads in the
// local environment (S1.1-10). Elsewhere they answer `request.not-found`, as
// a route that does not exist; an internal role takes over from S1.3-01.

export const routeRunsEndpoint = defineEndpoint({
  operationId: 'routeRuns',
  method: 'GET',
  path: '/api/service/route-runs',
  summary:
    'The stored runs of Route requests, the latest first. Served in the local environment only.',
  response: routeRunListSchema,
});

export const routeRunEndpoint = defineEndpoint({
  operationId: 'routeRun',
  method: 'GET',
  path: '/api/service/route-runs/:runId',
  summary:
    'A stored run of Route requests: each request with its answer and its timings. Served in the local environment only.',
  params: z.strictObject({ runId: z.uuid() }),
  response: routeRunSchema,
  errors: ['planning.run-unknown'],
});

/** Every endpoint of the API. A test of the API checks that each route is bound to one of these. */
export const endpoints: readonly Endpoint[] = [
  healthEndpoint,
  livenessEndpoint,
  compatibilityEndpoint,
  citiesEndpoint,
  cityMapEndpoint,
  placesNearEndpoint,
  routeRequestEndpoint,
  journalEndpoint,
  savedRoutesEndpoint,
  routeVersionEndpoint,
  routeActionEndpoint,
  routeEditEndpoint,
  routePageAddressEndpoint,
  routePageEndpoint,
  routeRunsEndpoint,
  routeRunEndpoint,
];

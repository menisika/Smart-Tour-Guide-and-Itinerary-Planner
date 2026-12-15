import { z } from 'zod';

import {
  cityListSchema,
  cityMapAddressSchema,
  MAX_NEARBY_PLACES,
  MAX_NEARBY_RADIUS_METERS,
  nearbyPlacesSchema,
} from './city-version.ts';
import { compatibilityReportSchema } from './compatibility.ts';
import {
  consoleChangeAnswerSchema,
  consoleEditsSchema,
  consoleHistorySchema,
  consoleHoursQuerySchema,
  consoleHoursSchema,
  consoleMeSchema,
  consoleMergeSchema,
  consoleMoveAnswerSchema,
  consoleMoveSchema,
  consolePlaceSchema,
  consolePlacesQuerySchema,
  consolePlacesSchema,
  consoleSplitAnswerSchema,
  consoleSplitSchema,
  consoleUndoSchema,
} from './console.ts';
import {
  consoleChangeSchema,
  consoleChangesQuerySchema,
  consoleChangesSchema,
  consoleDecisionAnswerSchema,
  consoleDecisionSchema,
  consoleEditAcceptSchema,
  consoleGroupAcceptSchema,
  consoleHeldRunAnswerSchema,
  consoleHeldRunSchema,
} from './console-changes.ts';
import {
  consoleCheckChangeSchema,
  consoleCheckRunsSchema,
  consoleCheckStartAnswerSchema,
  consoleConfirmAnswerSchema,
  consoleConfirmSchema,
  consoleDoubtfulAnswerSchema,
  consoleDoubtfulDecisionSchema,
  consoleEnterHoursSchema,
  consoleFreshnessCheckSchema,
  consoleFreshnessChecksSchema,
  consoleReadingAnswerSchema,
  consoleSourcesSchema,
  consoleWebsitesSchema,
} from './console-sources.ts';
import type { ErrorCode } from './errors.ts';
import { type InternalRole, internalRoles } from './internal-roles.ts';
import { healthReportSchema, livenessReportSchema } from './health.ts';
import { journalAcknowledgementSchema, journalBatchSchema } from './journal.ts';
import { knowledgeErrorCodes, placeKnowledgeSchema } from './knowledge.ts';
import {
  answeredInvitationSchema,
  answerInvitationSchema,
  castVoteSchema,
  chooseOptionSchema,
  createdOutingSchema,
  createOutingSchema,
  invitationParamsSchema,
  memberTokenSchema,
  offerOptionsSchema,
  outingIdParamsSchema,
  outingListSchema,
  partyViewSchema,
} from './party.ts';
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
  jobLaunchAnswerSchema,
  jobLaunchRequestSchema,
  jobLaunchSchema,
  launchIdParamsSchema,
  tickReportSchema,
} from './scheduler.ts';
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
 * - `internal` — a person who holds one of the internal roles the endpoint
 *   names in `roles` (`ACC-7…9`); anything else is refused with
 *   `access.refused` and logged. Who holds which role is read from the
 *   database on every request, never from the token (ADR-0019, point 6).
 * - `scheduler` — the platform's one scheduler job and whoever operates the
 *   environment (ADR-0024, rule 3): the request carries the scheduler's
 *   credential in the header `SCHEDULER_HEADER` of `scheduler.ts` — locally a
 *   secret shared with the cron container, in the cloud the scheduler's
 *   identity token (S2.0-11). Anything else is refused with `access.refused`.
 *
 * The token travels in the header {@link AUTHORIZATION_HEADER} as
 * `Bearer <token>`. A token that is sent is verified whatever the endpoint:
 * a forged or expired one is refused on a public endpoint too.
 */
export const endpointAccesses = ['public', 'person', 'internal', 'scheduler'] as const;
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
  /**
   * The internal roles any one of which lets a person call an `internal`
   * endpoint; empty for every other access. An internal endpoint names at
   * least one: `defineEndpoint` refuses one that names none.
   */
  readonly roles: readonly InternalRole[];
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
  readonly roles?: readonly InternalRole[];
}

/** An endpoint is declared wrongly: internal with no role, or a role on one that is not internal. */
export class EndpointDeclarationError extends Error {
  constructor(operationId: string, problem: string) {
    super(`The endpoint ${operationId} ${problem}.`);
    this.name = 'EndpointDeclarationError';
  }
}

const nothing = z.strictObject({});

/**
 * Fills what an endpoint leaves out: no parameters, no query, no body, `200`,
 * version required, public. An `internal` endpoint names the roles that may
 * call it; any other names none.
 */
export function defineEndpoint<
  Params extends NamedValues = typeof nothing,
  Query extends NamedValues = typeof nothing,
  Body extends z.ZodType = z.ZodNever,
  Response extends z.ZodType = z.ZodType,
>(
  definition: EndpointDefinition<Params, Query, Body, Response>,
): Endpoint<Params, Query, Body, Response> {
  const access = definition.access ?? 'public';
  const roles = [...(definition.roles ?? [])];
  if (access === 'internal' && roles.length === 0) {
    throw new EndpointDeclarationError(definition.operationId, 'is internal and names no role');
  }
  if (access !== 'internal' && roles.length > 0) {
    throw new EndpointDeclarationError(
      definition.operationId,
      `names roles and is ${access}: only an internal endpoint needs a role`,
    );
  }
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
    access,
    roles,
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

// What the guide knows of a Place (`KNW-4…8`, `KNW-15…17`; S1.11-01).

/**
 * What a person reads of a Place, to anyone and without a token, as the
 * base of Places is public data: its photograph with its credit, its facts
 * with their sources, and its Story in each language, every factual
 * sentence of which cites facts of its Dossier.
 */
export const placeKnowledgeEndpoint = defineEndpoint({
  operationId: 'placeKnowledge',
  method: 'GET',
  path: '/api/places/:placeId/knowledge',
  summary:
    'What the guide knows of a Place: its name, its photograph with its author and licence, the facts of its Dossier each with its source, and its Story in each language, whose factual sentences cite those facts.',
  params: z.strictObject({ placeId: z.string().regex(/^[1-9][0-9]{0,18}$/) }),
  response: placeKnowledgeSchema,
  errors: [...knowledgeErrorCodes],
});

// The Party and its Outing (`PTY-1…12`; S1.11-01).

/**
 * Creates an Outing with its Party (`PTY-2`): the Organizer is a person —
 * a Guest is one —, and the Party begins with them. Its answer holds the
 * Invitation's token and the Organizer's own member token.
 */
export const createOutingEndpoint = defineEndpoint({
  operationId: 'createOuting',
  method: 'POST',
  path: '/api/outings',
  summary:
    'Creates an Outing with a date and time, a duration, a meeting point, a mode and a Travel Mode, with its Party of one — the Organizer, with their answer — and its Invitation link.',
  body: createOutingSchema,
  response: createdOutingSchema,
  status: 201,
  errors: ['places.city-unknown', 'places.city-not-published'],
  access: 'person',
});

/** The Outings a person organises, the next first: read on focus and to resume on another device. */
export const outingsEndpoint = defineEndpoint({
  operationId: 'outings',
  method: 'GET',
  path: '/api/outings',
  summary:
    'The Outings with a Party that the person organises, the one that starts first first, each with its state and how many members answered.',
  response: outingListSchema,
  access: 'person',
});

/**
 * Deletes an Outing, and with it its Party, every answer and every vote
 * (`PTY-5`): nothing of a Guest's answers is left. The Route chosen stays in
 * the Organizer's collection.
 */
export const deleteOutingEndpoint = defineEndpoint({
  operationId: 'deleteOuting',
  method: 'DELETE',
  path: '/api/outings/:outingId',
  summary:
    'Deletes an Outing of the Organizer with its Party, its Invitation, every answer and every vote.',
  params: outingIdParamsSchema,
  response: z.strictObject({ deleted: z.literal(true) }),
  errors: ['party.outing-unknown'],
  access: 'person',
});

/**
 * Replaces the Invitation link (`PTY-12`): the old one opens nothing from
 * then on, and says so.
 */
export const replaceInvitationEndpoint = defineEndpoint({
  operationId: 'replaceInvitation',
  method: 'POST',
  path: '/api/outings/:outingId/invitation',
  summary:
    'Gives the Party a new Invitation link; the old one answers that it was replaced from then on. The members keep their tokens.',
  params: outingIdParamsSchema,
  response: partyViewSchema,
  errors: ['party.outing-unknown', 'party.not-organizer'],
  access: 'person',
});

/**
 * Plans the Party's Route options for every member who answered (`PTY-7`,
 * `RTE-16`), or plans them again: the votes on the options before are
 * discarded (§4.8, rules). Counted as a Route request.
 */
export const planPartyOptionsEndpoint = defineEndpoint({
  operationId: 'planPartyOptions',
  method: 'POST',
  path: '/api/outings/:outingId/options',
  summary:
    "Plans the Route options of the Party for every member who answered — every member's Dealbreakers kept, the least satisfied member served first — and discards the votes on the options before.",
  params: outingIdParamsSchema,
  response: partyViewSchema,
  errors: [
    'party.outing-unknown',
    'party.not-organizer',
    'party.agreed',
    ...planningErrorCodes,
    'request.too-many',
    'server.busy',
  ],
  access: 'person',
});

/** Offers the options planned to the Party: the members vote from then on (§3.5, Deciding). */
export const offerPartyOptionsEndpoint = defineEndpoint({
  operationId: 'offerPartyOptions',
  method: 'POST',
  path: '/api/outings/:outingId/offer',
  summary: 'Offers the options planned to the Party, which votes on them from then on.',
  params: outingIdParamsSchema,
  body: offerOptionsSchema,
  response: partyViewSchema,
  errors: ['party.outing-unknown', 'party.not-organizer', 'party.options-changed', 'party.agreed'],
  access: 'person',
});

/**
 * The Organizer's choice (`PTY-10`; §3.5, Agreed): the option, saved in
 * their collection first as any offered option is, becomes the Route of the
 * Outing.
 */
export const choosePartyOptionEndpoint = defineEndpoint({
  operationId: 'choosePartyOption',
  method: 'POST',
  path: '/api/outings/:outingId/choice',
  summary:
    "Makes an option offered to the Party the Route of its Outing: the version of the Organizer's collection it was saved as. The Party has agreed from then on.",
  params: outingIdParamsSchema,
  body: chooseOptionSchema,
  response: partyViewSchema,
  errors: [
    'party.outing-unknown',
    'party.not-organizer',
    'party.not-deciding',
    'party.options-changed',
    'party.option-unknown',
  ],
  access: 'person',
});

/**
 * The Party as the reader of its Invitation sees it (`PTY-3`): anyone with
 * the link, with no token. A member's own answer and votes come with their
 * member token, the Organizer's powers with their person's token.
 */
export const invitationEndpoint = defineEndpoint({
  operationId: 'invitation',
  method: 'GET',
  path: '/api/invitations/:invitationToken',
  summary:
    'The Outing and its Party as the Invitation shows them: when, for how long, where the Party meets, who answered, and — once offered — the options and the votes.',
  params: invitationParamsSchema,
  query: z.strictObject({ member: memberTokenSchema.optional() }),
  response: partyViewSchema,
  errors: ['party.invitation-unknown', 'party.invitation-replaced', 'party.member-unknown'],
});

/**
 * An answer to an Invitation (`PTY-3`, `PTY-4`): with no account; a new
 * member gets their token, and the same token changes their answer. Counted
 * as a costly request (ADR-0028, point 3); the eleventh member is refused
 * (`PTY-6`).
 */
export const answerInvitationEndpoint = defineEndpoint({
  operationId: 'answerInvitation',
  method: 'POST',
  path: '/api/invitations/:invitationToken/answers',
  summary:
    'Joins the Party with an answer to its five questions, or changes the answer of the member whose token it carries; answers with the member token and the Party.',
  params: invitationParamsSchema,
  body: answerInvitationSchema,
  response: answeredInvitationSchema,
  errors: [
    'party.invitation-unknown',
    'party.invitation-replaced',
    'party.member-unknown',
    'party.full',
    'request.too-many',
  ],
});

/** A member's vote on an option offered (`PTY-10`). */
export const castVoteEndpoint = defineEndpoint({
  operationId: 'castVote',
  method: 'POST',
  path: '/api/invitations/:invitationToken/votes',
  summary:
    'Marks an option offered to the Party "for" or "against" for the member whose token it carries — the Organizer by their token —, or takes the mark back.',
  params: invitationParamsSchema,
  body: castVoteSchema,
  response: partyViewSchema,
  errors: [
    'party.invitation-unknown',
    'party.invitation-replaced',
    'party.member-unknown',
    'party.not-deciding',
    'party.options-changed',
    'party.option-unknown',
  ],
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

// The internal console (S1.3-05). Every endpoint needs an internal role, which
// the API reads from its database on every request (ADR-0019, point 6), and
// refuses and logs anyone else (`ACC-9`). Every endpoint that changes
// something writes one entry of the audit log in the transaction of its change
// (`ACC-8`). The work on Places is the Curator's.

/** The roles the person holds: the first thing the console asks, and what it opens to them. */
export const consoleMeEndpoint = defineEndpoint({
  operationId: 'consoleMe',
  method: 'GET',
  path: '/api/console/me',
  summary:
    'The internal roles the person of the token holds, as the database says. A person with none is refused and the refusal is logged.',
  response: consoleMeSchema,
  access: 'internal',
  roles: internalRoles,
});

const consolePlaceParams = z.strictObject({ placeId: z.string().min(1).max(128) });

export const consolePlacesEndpoint = defineEndpoint({
  operationId: 'consolePlaces',
  method: 'GET',
  path: '/api/console/cities/:cityId/places',
  summary:
    'The Places of a city found by a part of a name in any language, a kind, an area, a status, among the Key Places or the flagged Territories, with the counts of the city and how its Key Places got on the list.',
  params: cityParams,
  query: consolePlacesQuerySchema,
  response: consolePlacesSchema,
  errors: ['console.city-unknown', 'console.place-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consolePlaceEndpoint = defineEndpoint({
  operationId: 'consolePlace',
  method: 'GET',
  path: '/api/console/places/:placeId',
  summary:
    'A Place with every attribute it holds, each with the change record that set it — its Source, the record there and its licence — and the one that last confirmed it; its parent, nested Places, records of Sources and protection.',
  params: consolePlaceParams,
  response: consolePlaceSchema,
  errors: ['console.place-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleHistoryEndpoint = defineEndpoint({
  operationId: 'consolePlaceHistory',
  method: 'GET',
  path: '/api/console/places/:placeId/history',
  summary:
    'The change records of a Place in the order they were written, with those of other Places that name it, each with whether it can be undone and why not.',
  params: consolePlaceParams,
  response: consoleHistorySchema,
  errors: ['console.place-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleHoursEndpoint = defineEndpoint({
  operationId: 'consolePlaceHours',
  method: 'GET',
  path: '/api/console/places/:placeId/hours',
  summary:
    'The opening hours of a Place resolved into intervals over two weeks, as the planner sees them — with hours given in the query in place of its own, for a preview before an edit is saved. Changes nothing.',
  params: consolePlaceParams,
  query: consoleHoursQuerySchema,
  response: consoleHoursSchema,
  errors: ['console.place-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleEditsEndpoint = defineEndpoint({
  operationId: 'consoleEditPlace',
  method: 'POST',
  path: '/api/console/places/:placeId/edits',
  summary:
    "Saves a Curator's edits of a Place's attributes, each a change record accepted as it is made, which no Source changes afterwards; in one transaction with one entry of the audit log.",
  params: consolePlaceParams,
  body: consoleEditsSchema,
  response: consoleChangeAnswerSchema,
  errors: ['console.place-unknown', 'console.place-merged', 'console.edit-refused'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleUndoEndpoint = defineEndpoint({
  operationId: 'consoleUndoChange',
  method: 'POST',
  path: '/api/console/changes/:recordId/undo',
  summary:
    'Undoes a change of an attribute of a Place: a new record restoring the value before it, refused when a later record changed the same attribute.',
  params: z.strictObject({ recordId: z.string().min(1).max(128) }),
  body: consoleUndoSchema,
  response: consoleChangeAnswerSchema,
  errors: ['console.change-unknown', 'console.undo-refused', 'console.place-merged'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleMergeEndpoint = defineEndpoint({
  operationId: 'consoleMergePlaces',
  method: 'POST',
  path: '/api/console/places/:placeId/merge',
  summary:
    'Merges a duplicate into the Place: the duplicate keeps its row with a marker that resolves to this Place, and its records of Sources come along. A split gives it back.',
  params: consolePlaceParams,
  body: consoleMergeSchema,
  response: consoleChangeAnswerSchema,
  errors: ['console.place-unknown', 'console.place-merged', 'console.merge-refused'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleSplitEndpoint = defineEndpoint({
  operationId: 'consoleSplitPlace',
  method: 'POST',
  path: '/api/console/places/:placeId/split',
  summary:
    'Splits records of Sources off the Place: a Place merged in before is given back with its identifier, otherwise a new Place is made of them.',
  params: consolePlaceParams,
  body: consoleSplitSchema,
  response: consoleSplitAnswerSchema,
  status: 201,
  errors: ['console.place-unknown', 'console.place-merged', 'console.split-refused'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleMoveEndpoint = defineEndpoint({
  operationId: 'consoleMovePlace',
  method: 'POST',
  path: '/api/console/places/:placeId/move',
  summary:
    'The Place moved: it is closed for good and its Dossier is re-linked to the Place it is now.',
  params: consolePlaceParams,
  body: consoleMoveSchema,
  response: consoleMoveAnswerSchema,
  errors: ['console.place-unknown', 'console.place-merged', 'console.edit-refused'],
  access: 'internal',
  roles: ['curator'],
});

// The Curator's queues (S1.3-08): the Proposed Changes and the held runs, the
// Sources and their doubtful matches, the Freshness Checks, what the website
// check found and the Places to check in person.

const recordParams = z.strictObject({ recordId: z.string().min(1).max(128) });
const heldRunParams = z.strictObject({ heldRunId: z.string().min(1).max(128) });
const checkParams = z.strictObject({ checkId: z.string().min(1).max(64) });
const readingParams = z.strictObject({ readingId: z.string().min(1).max(128) });

export const consoleChangesEndpoint = defineEndpoint({
  operationId: 'consoleChanges',
  method: 'GET',
  path: '/api/console/cities/:cityId/changes',
  summary:
    "The open Proposed Changes of a city grouped by run and by sort, a Place's together, ordered by Key Place, popularity and age; the held runs; and what was applied without a person in the last thirty days.",
  params: cityParams,
  query: consoleChangesQuerySchema,
  response: consoleChangesSchema,
  errors: ['console.city-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleChangeEndpoint = defineEndpoint({
  operationId: 'consoleChange',
  method: 'GET',
  path: '/api/console/changes/:recordId',
  summary:
    'One change record with its evidence beside the current value, the other origins that propose something else for the same attribute, and whether it can be undone.',
  params: recordParams,
  response: consoleChangeSchema,
  errors: ['console.change-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleAcceptChangeEndpoint = defineEndpoint({
  operationId: 'consoleAcceptChange',
  method: 'POST',
  path: '/api/console/changes/:recordId/accept',
  summary: 'Accepts a Proposed Change, in one transaction with one entry of the audit log.',
  params: recordParams,
  body: consoleDecisionSchema,
  response: consoleDecisionAnswerSchema,
  errors: ['console.change-unknown', 'console.change-decided', 'console.place-merged'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleRejectChangeEndpoint = defineEndpoint({
  operationId: 'consoleRejectChange',
  method: 'POST',
  path: '/api/console/changes/:recordId/reject',
  summary:
    'Rejects a Proposed Change: its origin does not propose the value again until it says another. One entry of the audit log.',
  params: recordParams,
  body: consoleDecisionSchema,
  response: consoleDecisionAnswerSchema,
  errors: ['console.change-unknown', 'console.change-decided', 'console.place-merged'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleEditAcceptChangeEndpoint = defineEndpoint({
  operationId: 'consoleEditAcceptChange',
  method: 'POST',
  path: '/api/console/changes/:recordId/edit-accept',
  summary:
    "Accepts a Proposed Change with the Curator's value in place of the one proposed, which is rejected in favour of it. One entry of the audit log.",
  params: recordParams,
  body: consoleEditAcceptSchema,
  response: consoleDecisionAnswerSchema,
  errors: [
    'console.change-unknown',
    'console.change-decided',
    'console.place-merged',
    'console.edit-refused',
  ],
  access: 'internal',
  roles: ['curator'],
});

export const consoleAcceptGroupEndpoint = defineEndpoint({
  operationId: 'consoleAcceptChangeGroup',
  method: 'POST',
  path: '/api/console/change-groups/accept',
  summary:
    'Accepts at once every Proposed Change of an open group of a low-risk sort, as the Curator saw it; refused when the records are not all of that group, or the group is not of low risk. One entry of the audit log.',
  body: consoleGroupAcceptSchema,
  response: consoleDecisionAnswerSchema,
  errors: ['console.group-refused'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleHeldRunEndpoint = defineEndpoint({
  operationId: 'consoleHeldRun',
  method: 'GET',
  path: '/api/console/held-runs/:heldRunId',
  summary:
    'A run held because it would have changed too much: what it would have done by sort, the limits it passed, and the runs of its Sources before it.',
  params: heldRunParams,
  response: consoleHeldRunSchema,
  errors: ['console.held-run-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleReleaseHeldRunEndpoint = defineEndpoint({
  operationId: 'consoleReleaseHeldRun',
  method: 'POST',
  path: '/api/console/held-runs/:heldRunId/release',
  summary:
    'Releases a held run: the job that applies its changes, as its Sources said them, is launched. One entry of the audit log.',
  params: heldRunParams,
  body: consoleDecisionSchema,
  response: consoleHeldRunAnswerSchema,
  status: 202,
  errors: ['console.held-run-unknown', 'console.held-run-decided'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleDiscardHeldRunEndpoint = defineEndpoint({
  operationId: 'consoleDiscardHeldRun',
  method: 'POST',
  path: '/api/console/held-runs/:heldRunId/discard',
  summary:
    'Discards a held run: nothing of it is applied. A later run of its Sources is judged again. One entry of the audit log.',
  params: heldRunParams,
  body: consoleDecisionSchema,
  response: consoleHeldRunAnswerSchema,
  errors: ['console.held-run-unknown', 'console.held-run-decided'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleSourcesEndpoint = defineEndpoint({
  operationId: 'consoleSources',
  method: 'GET',
  path: '/api/console/cities/:cityId/sources',
  summary:
    'Each Source with its licence, its last run, its records, the share matched and its errors; the Places counted by country, region and city; and the doubtful matches of the city.',
  params: cityParams,
  response: consoleSourcesSchema,
  errors: ['console.city-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleDecideDoubtfulEndpoint = defineEndpoint({
  operationId: 'consoleDecideDoubtfulMatch',
  method: 'POST',
  path: '/api/console/doubtful-matches/decide',
  summary:
    'Decides a doubtful pair: one Place links the record to it; two different ones is remembered, and the pair is never queued again. One entry of the audit log.',
  body: consoleDoubtfulDecisionSchema,
  response: consoleDoubtfulAnswerSchema,
  errors: ['console.place-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleFreshnessChecksEndpoint = defineEndpoint({
  operationId: 'consoleFreshnessChecks',
  method: 'GET',
  path: '/api/console/freshness-checks',
  summary:
    'The table of Freshness Checks: what, how often, on or off, last and next run, and what each found.',
  response: consoleFreshnessChecksSchema,
  access: 'internal',
  roles: ['curator'],
});

export const consoleCheckRunsEndpoint = defineEndpoint({
  operationId: 'consoleFreshnessCheckRuns',
  method: 'GET',
  path: '/api/console/freshness-checks/:checkId/runs',
  summary:
    'The runs of a Freshness Check, newest first: what each read, proposed and applied, and how it ended.',
  params: checkParams,
  response: consoleCheckRunsSchema,
  errors: ['console.check-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleChangeCheckEndpoint = defineEndpoint({
  operationId: 'consoleChangeFreshnessCheck',
  method: 'POST',
  path: '/api/console/freshness-checks/:checkId',
  summary:
    'Switches a Freshness Check on or off, or changes how often it runs. One entry of the audit log.',
  params: checkParams,
  body: consoleCheckChangeSchema,
  response: consoleFreshnessCheckSchema,
  errors: ['console.check-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleStartCheckEndpoint = defineEndpoint({
  operationId: 'consoleStartFreshnessCheck',
  method: 'POST',
  path: '/api/console/freshness-checks/:checkId/start',
  summary:
    'Starts a Freshness Check by hand, through the JobLauncher port, and does not wait for it; two starts within a minute launch one run. One entry of the audit log.',
  params: checkParams,
  body: consoleDecisionSchema,
  response: consoleCheckStartAnswerSchema,
  status: 202,
  errors: ['console.check-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleWebsitesEndpoint = defineEndpoint({
  operationId: 'consoleWebsites',
  method: 'GET',
  path: '/api/console/cities/:cityId/websites',
  summary:
    'What the website Freshness Check found in the areas of a city opened to a Curator — the fragments beside the current hours — and the Places to check in person, never confirmed first.',
  params: cityParams,
  response: consoleWebsitesSchema,
  errors: ['console.city-unknown'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleEnterHoursEndpoint = defineEndpoint({
  operationId: 'consoleEnterWebsiteHours',
  method: 'POST',
  path: '/api/console/website-readings/:readingId/hours',
  summary:
    'Enters the hours a website showed: an accepted change of the hours with the fragment as its evidence. One entry of the audit log.',
  params: readingParams,
  body: consoleEnterHoursSchema,
  response: consoleReadingAnswerSchema,
  errors: [
    'console.reading-unknown',
    'console.reading-decided',
    'console.hours-unreadable',
    'console.place-merged',
  ],
  access: 'internal',
  roles: ['curator'],
});

export const consoleDismissReadingEndpoint = defineEndpoint({
  operationId: 'consoleDismissWebsiteReading',
  method: 'POST',
  path: '/api/console/website-readings/:readingId/dismiss',
  summary: 'Dismisses a fragment a website showed. One entry of the audit log.',
  params: readingParams,
  body: consoleDecisionSchema,
  response: consoleReadingAnswerSchema,
  errors: ['console.reading-unknown', 'console.reading-decided'],
  access: 'internal',
  roles: ['curator'],
});

export const consoleConfirmPlaceEndpoint = defineEndpoint({
  operationId: 'consoleConfirmPlace',
  method: 'POST',
  path: '/api/console/places/:placeId/confirm',
  summary:
    'Confirms a Place as it stands, checked in person: a confirmation of its status, and of its hours when it states them. One entry of the audit log.',
  params: consolePlaceParams,
  body: consoleConfirmSchema,
  response: consoleConfirmAnswerSchema,
  errors: ['console.place-unknown', 'console.place-merged'],
  access: 'internal',
  roles: ['curator'],
});

export const hourlyTickEndpoint = defineEndpoint({
  operationId: 'hourlyTick',
  method: 'POST',
  path: '/api/scheduler/tick',
  summary:
    'The tick of the hour (ADR-0024, rule 3): runs what is due in the request and launches the jobs that are due, once per hour however often it is called.',
  response: tickReportSchema,
  clientVersion: 'exempt',
  access: 'scheduler',
});

export const jobLaunchEndpoint = defineEndpoint({
  operationId: 'launchJob',
  method: 'POST',
  path: '/api/scheduler/launches',
  summary:
    'Launches the worker or a batch job registered for launching, through the JobLauncher port, and does not wait for it.',
  body: jobLaunchRequestSchema,
  response: jobLaunchAnswerSchema,
  status: 202,
  errors: ['scheduler.job-unknown'],
  clientVersion: 'exempt',
  access: 'scheduler',
});

export const jobLaunchStateEndpoint = defineEndpoint({
  operationId: 'jobLaunch',
  method: 'GET',
  path: '/api/scheduler/launches/:launchId',
  summary:
    'Where a launch stands: requested, started, ended with its exit status, or failed to launch.',
  params: launchIdParamsSchema,
  response: jobLaunchSchema,
  errors: ['scheduler.launch-unknown'],
  clientVersion: 'exempt',
  access: 'scheduler',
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
  placeKnowledgeEndpoint,
  createOutingEndpoint,
  outingsEndpoint,
  deleteOutingEndpoint,
  replaceInvitationEndpoint,
  planPartyOptionsEndpoint,
  offerPartyOptionsEndpoint,
  choosePartyOptionEndpoint,
  invitationEndpoint,
  answerInvitationEndpoint,
  castVoteEndpoint,
  routeRunsEndpoint,
  routeRunEndpoint,
  consoleMeEndpoint,
  consolePlacesEndpoint,
  consolePlaceEndpoint,
  consoleHistoryEndpoint,
  consoleHoursEndpoint,
  consoleEditsEndpoint,
  consoleUndoEndpoint,
  consoleMergeEndpoint,
  consoleSplitEndpoint,
  consoleMoveEndpoint,
  consoleChangesEndpoint,
  consoleChangeEndpoint,
  consoleAcceptChangeEndpoint,
  consoleRejectChangeEndpoint,
  consoleEditAcceptChangeEndpoint,
  consoleAcceptGroupEndpoint,
  consoleHeldRunEndpoint,
  consoleReleaseHeldRunEndpoint,
  consoleDiscardHeldRunEndpoint,
  consoleSourcesEndpoint,
  consoleDecideDoubtfulEndpoint,
  consoleFreshnessChecksEndpoint,
  consoleCheckRunsEndpoint,
  consoleChangeCheckEndpoint,
  consoleStartCheckEndpoint,
  consoleWebsitesEndpoint,
  consoleEnterHoursEndpoint,
  consoleDismissReadingEndpoint,
  consoleConfirmPlaceEndpoint,
  hourlyTickEndpoint,
  jobLaunchEndpoint,
  jobLaunchStateEndpoint,
];

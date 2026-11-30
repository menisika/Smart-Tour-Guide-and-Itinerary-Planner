import { z } from 'zod';

import { compatibilityReportSchema } from './compatibility.ts';
import type { ErrorCode } from './errors.ts';
import { healthReportSchema, livenessReportSchema } from './health.ts';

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
}

const nothing = z.strictObject({});

/** Fills what an endpoint leaves out: no parameters, no query, no body, `200`, version required. */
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

/** Every endpoint of the API. A test of the API checks that each route is bound to one of these. */
export const endpoints: readonly Endpoint[] = [
  healthEndpoint,
  livenessEndpoint,
  compatibilityEndpoint,
];

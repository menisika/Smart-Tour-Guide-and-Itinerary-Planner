import { z } from 'zod';

import { CLIENT_VERSION_HEADER, clientKinds } from './client-version.ts';
import { AUTHORIZATION_SCHEME, type Endpoint, type EndpointAccess } from './endpoints.ts';
import { errorCodes, errorEnvelopeSchema } from './errors.ts';
import { SCHEDULER_HEADER } from './scheduler.ts';

/**
 * Builds the OpenAPI 3.1 description of the API from the endpoints of
 * `contracts` (ADR-0025, point 2). It is a pure function; `scripts/openapi.mjs`
 * writes its result to `docs/api/openapi.json`, and `pnpm lint` fails when the
 * committed file differs from what the schemas give.
 */

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

const jsonSchemaOf = (schema: z.ZodType, io: 'input' | 'output'): Json => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, {
    io,
    unrepresentable: 'any',
    reused: 'inline',
  }) as Record<string, Json>;
  return rest;
};

/** `/api/routes/:routeId` → `/api/routes/{routeId}`. */
const openApiPath = (path: string) => path.replace(/:([A-Za-z]\w*)/g, '{$1}');

function parameters(endpoint: Endpoint): Json[] {
  const named = (where: 'path' | 'query', schema: z.ZodObject): Json[] =>
    Object.entries(schema.shape).map(([name, property]) => ({
      name,
      in: where,
      required: where === 'path' || !(property as z.ZodType).safeParse(undefined).success,
      schema: jsonSchemaOf(property as z.ZodType, 'input'),
    }));

  const header: Json[] =
    endpoint.clientVersion === 'required'
      ? [
          {
            name: CLIENT_VERSION_HEADER,
            in: 'header',
            required: true,
            description: `Which client this is and its version: <kind>/<major.minor.patch>, kind one of ${clientKinds.join(', ')}.`,
            schema: { type: 'string', pattern: `^(${clientKinds.join('|')})/\\d+\\.\\d+\\.\\d+$` },
          },
        ]
      : [];

  return [...named('path', endpoint.params), ...named('query', endpoint.query), ...header];
}

const TOKEN = 'firebaseToken';
const SCHEDULER = 'schedulerCredential';

/** A token is optional on a public endpoint and required on a person's or an internal one. */
const security: Readonly<Record<EndpointAccess, Json>> = {
  public: [{}, { [TOKEN]: [] }],
  person: [{ [TOKEN]: [] }],
  internal: [{ [TOKEN]: [] }],
  scheduler: [{ [SCHEDULER]: [] }],
};

const accessNote: Readonly<Record<EndpointAccess, string>> = {
  public: 'Needs no token.',
  person: 'Needs the token of a person, Guest or User.',
  internal: 'Needs the token of a person with an internal role.',
  scheduler: 'Needs the credential of the scheduler.',
};

function operation(endpoint: Endpoint): Json {
  const envelope = { $ref: '#/components/schemas/ErrorEnvelope' };
  const errorResponse = (description: string) => ({
    description,
    content: { 'application/json': { schema: envelope } },
  });

  return {
    operationId: endpoint.operationId,
    summary: endpoint.summary,
    description: accessNote[endpoint.access],
    security: security[endpoint.access],
    parameters: parameters(endpoint),
    ...(endpoint.body === null
      ? {}
      : {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: jsonSchemaOf(endpoint.body, 'input') } },
          },
        }),
    responses: {
      [String(endpoint.status)]: {
        description: 'The answer.',
        content: { 'application/json': { schema: jsonSchemaOf(endpoint.response, 'output') } },
      },
      default: errorResponse(
        `An error, in the one envelope. Codes of this endpoint: ${
          endpoint.errors.length === 0
            ? 'none besides the general ones'
            : endpoint.errors.join(', ')
        }.`,
      ),
    },
  };
}

export function buildOpenApiDocument(endpoints: readonly Endpoint[]): Json {
  const paths: Record<string, Record<string, Json>> = {};
  for (const endpoint of [...endpoints].sort((a, b) => a.path.localeCompare(b.path))) {
    const path = openApiPath(endpoint.path);
    paths[path] = { ...paths[path], [endpoint.method.toLowerCase()]: operation(endpoint) };
  }

  return {
    openapi: '3.1.1',
    info: {
      title: 'Promenade API',
      version: '0',
      description:
        'Generated from packages/contracts by `pnpm openapi`; do not edit. Every error answer uses the ErrorEnvelope, whose code is one of ErrorCode.',
    },
    paths,
    components: {
      schemas: {
        ErrorEnvelope: jsonSchemaOf(errorEnvelopeSchema, 'output'),
        ErrorCode: { type: 'string', enum: [...errorCodes] },
      },
      securitySchemes: {
        [TOKEN]: {
          type: 'http',
          scheme: AUTHORIZATION_SCHEME.toLowerCase(),
          description:
            'An ID token of Firebase Authentication, of an anonymous user (a Guest) or a registered one. A token that is sent is verified on every endpoint.',
        },
        [SCHEDULER]: {
          type: 'apiKey',
          in: 'header',
          name: SCHEDULER_HEADER,
          description:
            'The credential of the scheduler that calls the hourly tick: a secret shared with the cron container in the local environment.',
        },
      },
    },
  };
}

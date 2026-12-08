/**
 * What the tool asks of the local environment, as the web build asks it: the
 * published cities, Route requests, a Guest made in the Authentication
 * emulator, the save and the name of a Route by the web's actions, the
 * address of its Route Page and the Route as the page reads it.
 */
import { randomUUID } from 'node:crypto';

import {
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  CLIENT_VERSION_HEADER,
  type CityListing,
  citiesEndpoint,
  cityListSchema,
  errorEnvelopeSchema,
  livenessEndpoint,
  routeActionAnswerSchema,
  routeActionEndpoint,
  type RouteEntry,
  routePageAddressEndpoint,
  routePageAddressSchema,
  routePageEndpoint,
  type RouteRequest,
  routeRequestEndpoint,
  routeResponseSchema,
  type SharedRoute,
  sharedRouteSchema,
} from '@promenade/contracts';
import type { Offered } from './search.ts';

/** The tool asks as the web build does. */
const CLIENT = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };

/** A path of an endpoint with its parameters filled in. */
const pathOf = (path: string, params: Readonly<Record<string, string>>) =>
  path.replace(/:([A-Za-z]+)/g, (_whole, name: string) => encodeURIComponent(params[name] ?? ''));

/** What reads an answer: the `parse` of a schema of `contracts`. */
interface Reader<T> {
  parse(value: unknown): T;
}

/** An answer of the API that is an error, with the code of its envelope. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** Sends a request and reads its answer by `reader`, or throws with the error the API answered. */
async function call<T>(url: string, init: RequestInit, reader: Reader<T>): Promise<T> {
  const response = await fetch(url, init).catch((error: unknown) => {
    throw new Error(
      `Nothing answers at ${url} (${String(error)}). Is the local environment running?`,
    );
  });
  const text = await response.text();
  if (!response.ok) {
    const envelope = errorEnvelopeSchema.safeParse(safeJson(text));
    throw new ApiError(
      `${init.method ?? 'GET'} ${url} answered ${String(response.status)}${
        envelope.success
          ? ` ${envelope.data.error.code}: ${envelope.data.error.message}`
          : `: ${text.slice(0, 300)}`
      }`,
      response.status,
      envelope.success ? envelope.data.error.code : null,
    );
  }
  return reader.parse(safeJson(text));
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

const json = (body: unknown, token?: string): RequestInit => ({
  method: 'POST',
  headers: {
    ...CLIENT,
    'content-type': 'application/json',
    ...(token === undefined ? {} : { [AUTHORIZATION_HEADER]: `${AUTHORIZATION_SCHEME} ${token}` }),
  },
  body: JSON.stringify(body),
});

/** Whether the API answers at `origin`: its liveness, which touches nothing. */
export async function answersAt(origin: string): Promise<boolean> {
  try {
    const response = await fetch(`${origin}${livenessEndpoint.path}`, {
      signal: AbortSignal.timeout(3_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** The cities that have a published version. */
export async function publishedCities(api: string): Promise<readonly CityListing[]> {
  const list = await call(`${api}${citiesEndpoint.path}`, { headers: CLIENT }, cityListSchema);
  return list.cities.filter((city) => city.versionId !== null);
}

/** The answers that say the planner had no time for a request: the search takes it as too long. */
const OUT_OF_TIME = new Set(['planning.timed-out', 'server.busy']);

/**
 * Sends a Route request with no token, as the web sends one before a Guest
 * exists. A request the planner had no time for is answered as one.
 */
export async function offer(api: string, request: RouteRequest): Promise<Offered> {
  let response;
  try {
    response = await call(`${api}${routeRequestEndpoint.path}`, json(request), routeResponseSchema);
  } catch (error) {
    if (error instanceof ApiError && error.code !== null && OUT_OF_TIME.has(error.code)) {
      return { requestId: '', options: [], timedOut: true };
    }
    throw error;
  }
  return {
    requestId: response.requestId,
    options:
      response.answer.outcome === 'options'
        ? response.answer.routes.map((offered) => ({
            optionNumber: offered.route.optionNumber,
            stops: offered.route.stops.length,
          }))
        : [],
  };
}

/** The token in what the emulator answers a sign-up with. */
const issuedToken: Reader<string> = {
  parse(value) {
    const token = (value as { idToken?: unknown } | null)?.idToken;
    if (typeof token !== 'string') throw new Error('The Authentication emulator issued no token.');
    return token;
  },
};

/** A Guest made in the Authentication emulator at `host`, as the web makes one before its first save. */
export async function makeGuest(host: string): Promise<string> {
  // The emulator takes any key.
  const answer = await call(
    `http://${host}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"returnSecureToken":true}',
    },
    issuedToken,
  );
  return answer;
}

/** Sends an action about saved Routes, as the web build sends it. */
async function act(api: string, token: string, entry: RouteEntry): Promise<void> {
  await call(`${api}${routeActionEndpoint.path}`, json(entry, token), routeActionAnswerSchema);
}

/**
 * Saves an option of a stored request as a new Route of the Guest, names it,
 * and answers with the Route and the identifier of its Route Page.
 */
export async function saveOption(
  api: string,
  token: string,
  chosen: { readonly requestId: string; readonly optionNumber: number },
  name: string,
  nowSeconds: number,
): Promise<{ readonly routeId: string; readonly pageId: string }> {
  const routeId = randomUUID();
  await act(api, token, {
    type: 'route.version-created',
    version: 1,
    payload: {
      routeId,
      versionId: randomUUID(),
      parentVersionId: null,
      createdAt: nowSeconds,
      requestId: chosen.requestId,
      optionNumber: chosen.optionNumber,
    },
  });
  await act(api, token, {
    type: 'route.renamed',
    version: 1,
    payload: { routeId, name, renamedAt: nowSeconds },
  });
  const address = await call(
    `${api}${pathOf(routePageAddressEndpoint.path, { routeId })}`,
    { headers: { ...CLIENT, [AUTHORIZATION_HEADER]: `${AUTHORIZATION_SCHEME} ${token}` } },
    routePageAddressSchema,
  );
  return { routeId, pageId: address.pageId };
}

/** The Route as its Route Page shows it, read with no token. */
export async function sharedRoute(api: string, pageId: string): Promise<SharedRoute> {
  return call(
    `${api}${pathOf(routePageEndpoint.path, { pageId })}`,
    { headers: CLIENT },
    sharedRouteSchema,
  );
}

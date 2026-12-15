import {
  type BodyOf,
  type Endpoint,
  errorEnvelopeSchema,
  type ParamsOf,
  type ResponseOf,
} from '@promenade/contracts';

import { apiOrigin, callApi } from './client';

/**
 * How the API answered a request of an endpoint of `contracts`:
 *
 * - `ok` — the answer, held to the schema of the endpoint;
 * - `refused` — the error envelope: the stable `code` a screen chooses its
 *   text by (`error.<code>` of the catalogue), and for `request.too-many`
 *   when to try again;
 * - `unreachable` — no answer: the device is offline, the API is asleep, or
 *   this build has no address of the API. Nothing is thrown for it.
 */
export type ApiAnswer<Data> =
  | { readonly kind: 'ok'; readonly data: Data }
  | { readonly kind: 'refused'; readonly code: string; readonly retryAfterSeconds: number | null }
  | { readonly kind: 'unreachable' };

export interface EndpointInput<E extends Endpoint> {
  /** The parameters of the path; left out for an endpoint that has none. */
  readonly params?: ParamsOf<E>;
  /** The body; left out for an endpoint that takes none. */
  readonly body?: BodyOf<E>;
  /** The parameters of the query; a value left `undefined` is not sent. */
  readonly query?: Readonly<Record<string, string | undefined>>;
  readonly signal?: AbortSignal;
}

/** The path of an endpoint with its parameters filled in. */
export function pathOf(endpoint: Endpoint, params: Readonly<Record<string, unknown>> = {}): string {
  return endpoint.path.replace(/:([A-Za-z]\w*)/g, (_whole, name: string) =>
    encodeURIComponent(String(params[name])),
  );
}

/** The query of a request, with its question mark; nothing when it has no value. */
export function queryOf(query: Readonly<Record<string, string | undefined>> = {}): string {
  const pairs = Object.entries(query).flatMap(([name, value]) =>
    value === undefined ? [] : [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`],
  );
  return pairs.length === 0 ? '' : `?${pairs.join('&')}`;
}

/**
 * Asks an endpoint of `contracts` (ADR-0025, point 2): the method and the
 * path come from its definition, the request carries this client's version
 * and the token of the person the device holds, and the answer is parsed by
 * the schema of the endpoint. An answer that is neither the schema's nor the
 * error envelope — a newer or a broken server — is `refused` with
 * `server.unexpected`.
 */
export async function askEndpoint<E extends Endpoint>(
  endpoint: E,
  input: EndpointInput<E> = {},
  call: typeof callApi = callApi,
  origin: string | null = apiOrigin(),
): Promise<ApiAnswer<ResponseOf<E>>> {
  if (origin === null) return { kind: 'unreachable' };

  let response: Response;
  let answer: unknown;
  try {
    response = await call(
      origin,
      `${pathOf(endpoint, input.params ?? {})}${queryOf(input.query)}`,
      {
        method: endpoint.method,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        ...(input.body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(input.body) }),
      },
    );
    answer = await response.json();
  } catch {
    return { kind: 'unreachable' };
  }

  if (response.ok) {
    const parsed = endpoint.response.safeParse(answer);
    if (parsed.success) return { kind: 'ok', data: parsed.data as ResponseOf<E> };
    return { kind: 'refused', code: 'server.unexpected', retryAfterSeconds: null };
  }

  const envelope = errorEnvelopeSchema.safeParse(answer);
  if (!envelope.success) {
    return { kind: 'refused', code: 'server.unexpected', retryAfterSeconds: null };
  }
  return {
    kind: 'refused',
    code: envelope.data.error.code,
    retryAfterSeconds: envelope.data.error.retryAfterSeconds ?? null,
  };
}

import {
  AUTHORIZATION_HEADER,
  type Endpoint,
  errorEnvelopeSchema,
  type ResponseOf,
} from '@promenade/contracts';

import type { Translator } from '@promenade/i18n';

import { callApi } from '../client.ts';

/** What a request of an endpoint carries: its path parameters, query and body, as `contracts` defines them. */
export interface Asked {
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string | number | undefined>>;
  readonly body?: unknown;
}

/**
 * The API answered with its error envelope (ADR-0025, point 5): its code is
 * what a screen chooses its words by. A request that never reached the API
 * is `network`.
 */
export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(`The API answered ${String(status)} ${code}.`);
    this.name = 'ApiFailure';
  }
}

/**
 * How long the console waits for an answer before it says the API cannot be
 * reached and offers to ask again (`docs/ui-rules.md`, 5.1): every wait has
 * a limit.
 */
export const ANSWER_MS = 30_000;

/** The path of an endpoint with its parameters in place, and its query. */
export function addressOf(endpoint: Endpoint, asked: Asked = {}): string {
  const path = endpoint.path.replace(/:(\w+)/g, (_match, name: string) => {
    const value = asked.params?.[name];
    if (value === undefined)
      throw new Error(`The endpoint ${endpoint.operationId} needs "${name}".`);
    return encodeURIComponent(value);
  });
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(asked.query ?? {})) {
    if (value !== undefined && value !== '') query.set(name, String(value));
  }
  const written = query.toString();
  return written === '' ? path : `${path}?${written}`;
}

/**
 * Asks an endpoint of the API as `contracts` defines it, with the console's
 * version and the person's token, and reads the answer with the endpoint's
 * schema: a client typed by the same definitions the server validates with
 * (ADR-0025, point 2). An answer that is not what the contract says is a
 * failure, not data.
 */
export async function ask<E extends Endpoint>(
  endpoint: E,
  asked: Asked,
  token: string | null,
  signal?: AbortSignal,
): Promise<ResponseOf<E>> {
  const limit = new AbortController();
  const timer = setTimeout(() => {
    limit.abort();
  }, ANSWER_MS);
  const stop = () => {
    limit.abort();
  };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    return await answerOf(endpoint, asked, token, limit.signal, signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function answerOf<E extends Endpoint>(
  endpoint: E,
  asked: Asked,
  token: string | null,
  limited: AbortSignal,
  signal: AbortSignal | undefined,
): Promise<ResponseOf<E>> {
  let response: Response;
  let answer: unknown;
  try {
    response = await callApi(addressOf(endpoint, asked), {
      method: endpoint.method,
      headers: {
        ...(asked.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token === null ? {} : { [AUTHORIZATION_HEADER]: `Bearer ${token}` }),
      },
      ...(asked.body === undefined ? {} : { body: JSON.stringify(asked.body) }),
      signal: limited,
    });
    answer = await response.json().catch(() => null);
  } catch (error) {
    // A screen that moved on hears its own abort; an answer that did not come in time is the network's.
    if (signal?.aborted === true) throw error;
    throw new ApiFailure('network', 0);
  }
  if (!response.ok) {
    const envelope = errorEnvelopeSchema.safeParse(answer);
    throw new ApiFailure(
      envelope.success ? envelope.data.error.code : 'server.unexpected',
      response.status,
    );
  }
  const read = endpoint.response.safeParse(answer);
  if (!read.success) throw new ApiFailure('server.unexpected', response.status);
  return read.data as ResponseOf<E>;
}

/**
 * The words for a failure: the API's own for its codes, and for a request
 * that never reached it, that nothing was changed and the network is to be
 * checked — its true cause, not a general message.
 */
export function failureText(translator: Translator, code: string): string {
  return code === 'network' ? translator.t('console.unreachable.text') : translator.error(code);
}

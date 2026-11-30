import {
  type ClientVersion,
  clientVersionHeaders,
  compatibilityEndpoint,
  isUpdateRequired,
} from '@promenade/contracts';

import manifest from '../package.json';

/** The console at the version of its `package.json`, for the header every request carries. */
export const thisClient: ClientVersion = { kind: 'console', version: manifest.version };

/** A request of the API with the console's version, as every request must be sent. */
export function callApi(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, { ...init, headers: withClientHeaders(init) });
}

/** The headers of `init` with this client's version and `accept` set. */
function withClientHeaders(init: RequestInit): Headers {
  const headers = new Headers(init.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  for (const [name, value] of Object.entries(clientVersionHeaders(thisClient))) {
    headers.set(name, value);
  }
  return headers;
}

/** `true` when the API no longer serves this version of the console; `false` otherwise, offline included. */
export async function updateRequired(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await callApi(compatibilityEndpoint.path, { signal });
    return isUpdateRequired(await response.json());
  } catch {
    return false;
  }
}

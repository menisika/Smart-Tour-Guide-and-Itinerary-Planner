import { clientVersionHeaders, type ClientVersion } from '@promenade/contracts';
import { Platform } from 'react-native';

import appConfig from '../../app.json';

/**
 * Who this client is, for the header every request carries (ADR-0025,
 * point 4): the application on a phone, or the public web made from the same
 * code, at the version of `app.json`.
 */
export const thisClient: ClientVersion = {
  kind: Platform.OS === 'web' ? 'web' : 'mobile',
  version: appConfig.expo.version,
};

/**
 * Where the API is. The public web is served by the API itself, so its
 * requests go to the same origin. The application on a phone needs the
 * address from `EXPO_PUBLIC_API_ORIGIN`; without it, it asks nothing.
 */
export function apiOrigin(): string | null {
  // Written out in full: Metro inlines `process.env.EXPO_PUBLIC_…` only in this form.
  const configured: unknown = process.env.EXPO_PUBLIC_API_ORIGIN;
  if (typeof configured === 'string' && configured !== '') return configured.replace(/\/+$/, '');
  return Platform.OS === 'web' ? '' : null;
}

/** A request of the API with this client's version, as every request must be sent. */
export function callApi(origin: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${origin}${path}`, { ...init, headers: withClientHeaders(init) });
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

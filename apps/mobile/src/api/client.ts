import {
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  clientVersionHeaders,
  type ClientVersion,
} from '@promenade/contracts';
import { Platform } from 'react-native';

import appConfig from '../../app.json';
import { currentToken } from '../identity';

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

/**
 * A request of the API as every request must be sent: with this client's
 * version, and with the token of the person this device already holds, if it
 * holds one. It never makes a Guest: that happens at the first action the
 * server must remember (`ensureGuest`), and a device that holds nobody sends
 * no token.
 */
export async function callApi(
  origin: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(`${origin}${path}`, { ...init, headers: await withClientHeaders(init) });
}

/** The headers of `init` with this client's version, `accept` and the person's token set. */
async function withClientHeaders(init: RequestInit): Promise<Headers> {
  const headers = new Headers(init.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  for (const [name, value] of Object.entries(clientVersionHeaders(thisClient))) {
    headers.set(name, value);
  }
  if (!headers.has(AUTHORIZATION_HEADER)) {
    const token = await currentToken();
    if (token !== null) headers.set(AUTHORIZATION_HEADER, `${AUTHORIZATION_SCHEME} ${token}`);
  }
  return headers;
}

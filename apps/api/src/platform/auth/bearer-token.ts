import { AUTHORIZATION_SCHEME } from '@promenade/contracts';

/**
 * What a request says in its `Authorization` header:
 *
 * - `absent` — no header: the request carries no token;
 * - `token` — `Bearer <token>`, the token as it was sent;
 * - `unreadable` — a header that is something else: another scheme, no
 *   token, two tokens. It is a token sent wrongly, not a request without one.
 */
export type SentToken =
  | { readonly kind: 'absent' }
  | { readonly kind: 'token'; readonly token: string }
  | { readonly kind: 'unreadable' };

/**
 * The token of RFC 6750: the scheme in any case, one or more spaces, and the
 * characters a token may consist of — which leaves no room for a second value.
 */
const BEARER = new RegExp(`^${AUTHORIZATION_SCHEME} +([A-Za-z0-9\\-._~+/]+=*)$`, 'i');

export function sentTokenOf(header: string | undefined): SentToken {
  if (header === undefined) return { kind: 'absent' };

  const token = BEARER.exec(header.trim())?.[1];
  return token === undefined ? { kind: 'unreadable' } : { kind: 'token', token };
}

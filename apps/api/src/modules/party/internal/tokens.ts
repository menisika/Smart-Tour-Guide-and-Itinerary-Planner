import { createHash, randomBytes } from 'node:crypto';

/** The bytes of a token: 256 bits, which nobody guesses (`PTY-2`). */
const TOKEN_BYTES = 32;

/** A new token of the Party — of an Invitation or of a member: 43 characters of base64url. */
export function newPartyToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/**
 * What the server keeps of a member token or a replaced Invitation: its
 * SHA-256 in hexadecimal. The token itself is the browser's, and a copy of
 * the database speaks for nobody.
 */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

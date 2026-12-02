/**
 * The cookie the public web keeps the person's choice of language in.
 *
 * A browser has no database of the device, and the server must know the
 * choice before it renders the page — to write the page in that language and
 * to state it in `lang`. A cookie is the one place both read. It holds the
 * code of a language and nothing about the person.
 */
export const LANGUAGE_COOKIE = 'promenade_language';

/** A year: the choice is kept until the person changes it. */
const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** The language chosen, as a `Cookie` header or `document.cookie` holds it; `null` when none. */
export function chosenInCookies(cookies: string | null | undefined): string | null {
  if (cookies === null || cookies === undefined) return null;

  for (const pair of cookies.split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1 || pair.slice(0, separator).trim() !== LANGUAGE_COOKIE) continue;
    try {
      const code = decodeURIComponent(pair.slice(separator + 1).trim());
      return code === '' ? null : code;
    } catch {
      return null;
    }
  }
  return null;
}

/** What to write into `document.cookie` to keep the choice, or to forget it with `null`. */
export function cookieFor(code: string | null, secure: boolean): string {
  const attributes = `Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
  return code === null
    ? `${LANGUAGE_COOKIE}=; Max-Age=0; ${attributes}`
    : `${LANGUAGE_COOKIE}=${encodeURIComponent(code)}; Max-Age=${MAX_AGE_SECONDS}; ${attributes}`;
}

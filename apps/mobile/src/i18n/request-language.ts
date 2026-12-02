import {
  interfaceCatalogue,
  parseAcceptLanguage,
  resolveLanguage,
  type Catalogue,
} from '@promenade/i18n';

import { chosenInCookies } from './cookie';

/** The headers of a request, as far as the language is concerned. */
export interface LanguageHeaders {
  get(name: string): string | null;
}

/**
 * The language a page is rendered in on the server: the one the person chose
 * (the cookie), otherwise the first language of their browser that the
 * interface has (`Accept-Language`), otherwise the fallback — which is what a
 * messenger's robot, sending neither, is given.
 *
 * The page and everything written before it — its title, its link preview —
 * take the language from here, so that they agree.
 */
export function languageOfRequest(
  headers: LanguageHeaders,
  catalogue: Catalogue = interfaceCatalogue,
): string {
  return resolveLanguage(catalogue, {
    chosen: chosenInCookies(headers.get('cookie')),
    preferred: parseAcceptLanguage(headers.get('accept-language')),
  });
}

/** The headers of a request that decide the language: a cache keeps a page apart by them. */
export const LANGUAGE_VARIES_BY = 'Accept-Language, Cookie';

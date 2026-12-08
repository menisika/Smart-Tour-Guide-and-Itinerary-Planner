import { defaultLocale, translate, type MessageKey } from '@promenade/i18n';
import type { GenerateMetadataFunction } from 'expo-router/server';

import { languageOfRequest } from '../i18n/request-language';

/**
 * The title and the link-preview tags of a page of the shell, written on the
 * server before the page is rendered (ADR-0007, point 2). Route Pages and
 * Invitation pages will build theirs from the request; these are fixed.
 */
export function shellPageMetadata(titleKey?: MessageKey): GenerateMetadataFunction {
  return (request) => {
    // The language of the page itself (`app/+html.tsx`); a page rendered with
    // no request behind it is written in the default language.
    const language = request === undefined ? defaultLocale : languageOfRequest(request.headers);
    const title = pageTitle((key) => translate(language, key), titleKey);
    const description = translate(language, 'app.tagline');
    return { title, description, openGraph: { title, description, locale: language } };
  };
}

/** The title of a page whose name is no text of the catalogue — a Route's — and the application's. */
export function namedPageTitle(say: (key: MessageKey) => string, name: string): string {
  return `${name} — ${say('app.name')}`;
}

/**
 * The title of a page of the shell: the page's name and the application's, or
 * the application's alone. One wording for the server and for `PageTitle`.
 */
export function pageTitle(say: (key: MessageKey) => string, titleKey?: MessageKey): string {
  const name = say('app.name');
  return titleKey === undefined ? name : `${say(titleKey)} — ${name}`;
}

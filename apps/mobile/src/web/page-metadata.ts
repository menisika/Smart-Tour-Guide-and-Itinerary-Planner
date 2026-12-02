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
    const name = translate(language, 'app.name');
    const title = titleKey === undefined ? name : `${translate(language, titleKey)} — ${name}`;
    const description = translate(language, 'app.tagline');
    return { title, description, openGraph: { title, description, locale: language } };
  };
}

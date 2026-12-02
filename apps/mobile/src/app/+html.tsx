import { interfaceCatalogue } from '@promenade/i18n';
import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import { requestHeaders, setResponseHeaders } from 'expo-server';
import type { ReactNode } from 'react';

import { LANGUAGE_VARIES_BY, languageOfRequest } from '../i18n/request-language';
import { ServerLanguageContext } from '../i18n/ServerLanguage';

/**
 * The language of the page being rendered, from the request it answers: the
 * person's choice, then their browser's languages (`request-language.ts`).
 * The answer is marked as depending on those headers, so that a cache never
 * gives a page in one language to a person who asked in another.
 *
 * A page rendered with no request behind it — ahead of time, or by a
 * development server — has nobody to ask and is written in the fallback
 * language; the browser corrects it once it has taken the page over.
 */
function languageOfThisRequest(): string {
  let headers;
  try {
    headers = requestHeaders();
  } catch {
    // The one thing expected to fail here: there is no request to ask.
    return interfaceCatalogue.fallback;
  }

  setResponseHeaders((answer) => {
    answer.append('Vary', LANGUAGE_VARIES_BY);
  });
  return languageOfRequest(headers);
}

/**
 * The document around every page of the public web, rendered on the server
 * only. It is the router's own document with one difference: `lang` states
 * the language the page is written in (`NFR-27`) — a screen reader reads a
 * page by the rules of the language its `lang` names — and the application
 * inside is told the same language, so that the words and the attribute agree.
 */
export default function Root({ children }: { readonly children: ReactNode }) {
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();
  const language = languageOfThisRequest();

  return (
    <html {...htmlAttributes} lang={language}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        <ServerLanguageContext value={language}>{children}</ServerLanguageContext>
        {bodyNodes}
      </body>
    </html>
  );
}

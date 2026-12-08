import { router, useLoaderData, useLocalSearchParams } from 'expo-router';
import type { GenerateMetadataFunction, LoaderFunction } from 'expo-router/server';
import type { RoutePageRead } from '@promenade/contracts';

import { languageOfRequest } from '../../i18n/request-language';
import { RoutePageScreen } from '../../route-page/RoutePageScreen';
import { routePageMetadata } from '../../route-page/route-page-metadata';
import { readOnServer } from '../../route-page/shown-shared';
import { defaultLocale } from '@promenade/i18n';

/** The page's address from the parameters of its path. */
const pageIdOf = (params: Record<string, string | string[]>): string => {
  const value = params.pageId;
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
};

/**
 * The Route the server renders the page with (ADR-0007, point 2): read inside
 * the API's process, so that the HTML a messenger or a reader without
 * JavaScript gets holds the Route's stops.
 */
export const loader: LoaderFunction<RoutePageRead | null> = (_request, params) =>
  readOnServer(pageIdOf(params));

/** The title and the link-preview tags, in the language of the request. */
export const generateMetadata: GenerateMetadataFunction = async (request, params) => {
  const pageId = pageIdOf(params);
  const language = request === undefined ? defaultLocale : languageOfRequest(request.headers);
  const origin = request === undefined ? null : new URL(request.url).origin;
  return routePageMetadata(await readOnServer(pageId), pageId, language, origin);
};

/**
 * The Route Page on the public web (`EDT-7`, `CAT-1`), at `/r/<pageId>`:
 * rendered on the server with the Route read there, and read again from the
 * browser only where the server could not.
 */
export default function RoutePageRoute() {
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  const initial = useLoaderData<typeof loader>();
  return (
    <RoutePageScreen
      pageId={pageId}
      initial={initial}
      onOpenRoute={(routeId) => {
        router.push(`/route/${routeId}`);
      }}
      onStart={() => {
        router.push('/');
      }}
      onBack={() => {
        router.push('/');
      }}
    />
  );
}

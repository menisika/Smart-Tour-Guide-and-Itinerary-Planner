import { routePagePath, routePreviewPath, type RoutePageRead } from '@promenade/contracts';
import { translate, type MessageKey } from '@promenade/i18n';
import type { Metadata } from 'expo-router/server';

import { namedPageTitle } from '../web/page-metadata';
import { sharedTitle, stopNames } from './shown-shared';

/** The size the server draws the link preview's picture at (`route-preview.ts` of the API). */
export const PREVIEW_SIZE = { width: 1200, height: 630 } as const;

/**
 * The title and the link-preview tags of a Route Page (`EDT-7`; ADR-0007,
 * point 2), written on the server in the language of the request: the
 * Route's name, its stops in order and the picture of its walking line, at
 * the full address a messenger fetches it from. A page that shows no Route
 * says why in its title.
 */
export function routePageMetadata(
  read: RoutePageRead | null,
  pageId: string,
  language: string,
  /** The origin the page was asked for at; `null` where there was no request. */
  origin: string | null,
): Metadata {
  const say = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(language, key, values);
  if (!read?.ok) {
    const [title, note]: readonly [MessageKey, MessageKey] =
      read === null
        ? ['routes.page.loading', 'app.tagline']
        : read.code === 'planning.route-page-deleted'
          ? ['routes.page.deleted', 'routes.page.deleted.note']
          : ['routes.page.unknown', 'routes.page.unknown.note'];
    const named = namedPageTitle(say, say(title));
    return {
      title: named,
      description: say(note),
      robots: 'noindex',
      openGraph: { title: named, description: say(note), locale: language },
    };
  }

  const shared = read.route;
  const name = sharedTitle(say, shared);
  const stops = stopNames(shared, language);
  const description = say('routes.page.description', {
    count: stops.length,
    stops: stops.join(', '),
  });
  const absolute = (path: string) => (origin === null ? path : `${origin}${path}`);
  const image = {
    url: absolute(routePreviewPath(pageId)),
    width: PREVIEW_SIZE.width,
    height: PREVIEW_SIZE.height,
    type: 'image/png',
    alt: name,
  };
  return {
    title: namedPageTitle(say, name),
    description,
    // A Route Page is for the people its link was sent to, not for a search engine.
    robots: 'noindex',
    openGraph: {
      title: name,
      description,
      type: 'website',
      url: absolute(routePagePath(pageId)),
      siteName: say('app.name'),
      locale: language,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: name, description, images: [image.url] },
  };
}

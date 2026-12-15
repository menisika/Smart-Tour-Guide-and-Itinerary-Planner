import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  INVITATION_READER_KEY,
  type InvitationReader,
  ROUTE_PAGE_READER_KEY,
  type RoutePageReader,
  routePageIdSchema,
} from '@promenade/contracts';
import type * as ExpoExpressAdapter from 'expo-server/adapter/express';
import type { NextFunction, Request, Response } from 'express';

import { RoutePreviewImages } from './route-preview-images.ts';

/**
 * Expo publishes its Express adapter in two builds, and Node.js can load only
 * the CommonJS one: the files of the ES-module build import each other without
 * extensions, which a bundler resolves and Node.js does not (expo-server
 * 58.1.0). So the adapter is loaded with `require`, as Expo's own
 * documentation does, and only when there is a public web to serve.
 */
function loadExpoExpressAdapter(): typeof ExpoExpressAdapter {
  const requireCommonJs = createRequire(import.meta.url);
  return requireCommonJs('expo-server/adapter/express') as typeof ExpoExpressAdapter;
}

/** Every endpoint of the API lives under this prefix. */
export const API_PREFIX = 'api';

/** True for a path that the API answers itself; everything else is the public web. */
export function isApiPath(path: string): boolean {
  return (
    path === `/${API_PREFIX}` ||
    path.startsWith(`/${API_PREFIX}/`) ||
    path === '/health' ||
    path.startsWith('/health/')
  );
}

/**
 * How the files of the client build are served.
 *
 * Expo keeps an asset under the path of the package it came from, and with
 * pnpm that path has a folder named `.pnpm`: the typefaces of the design
 * system live under `assets/__node_modules/.pnpm/…`. A static server leaves
 * out any path with a segment that starts with a dot unless told otherwise,
 * and the folder holds nothing but the export that was built to be served.
 */
export const CLIENT_FILE_OPTIONS = { maxAge: '1h', index: false, dotfiles: 'allow' } as const;

/** The path of a link preview's picture: `routePreviewPath` of `contracts`. */
const PREVIEW_PATH = /^\/r\/([^/]+)\/preview\.png$/;

/** How long a messenger or a browser may keep a picture before asking again. */
const PREVIEW_CACHE = 'public, max-age=300';

/** What the public web reads of the API's modules, and where the fonts of its pictures are. */
export interface PublicWebParts {
  /** The exported public web, or `null` when it is not mounted. */
  readonly publicWebDir: string | null;
  /** What a Route Page shows (`ROUTE_PAGES_API` of the planning module). */
  readonly routePages: RoutePageReader;
  /** What an Invitation page shows (`INVITATIONS_API` of the party module; S1.11-01). */
  readonly invitations: InvitationReader;
  /** The fonts of the link preview's picture: `AppConfig.previewFontDir`. */
  readonly previewFontDir: string;
}

/**
 * Serves the public web from inside the API's process (ADR-0007, point 2):
 * the server build of the Expo application renders pages on each request,
 * through Expo's documented Express adapter, and the client build is served
 * as static files. A page opened from a messenger pays for one cold start.
 *
 * A page reads a Route Page through the reader put at
 * `ROUTE_PAGE_READER_KEY` of `globalThis`, and an Invitation through the one
 * at `INVITATION_READER_KEY` — the same process, so no request
 * goes over the network and none is counted against the limits of the
 * address of the server itself. The picture of a Route Page's link preview,
 * `/r/<page>/preview.png`, is drawn here, beside the pages and outside the
 * API's routes: a messenger's robot sends no client header.
 *
 * `publicWebDir` is the output of `expo export --platform web`, with its
 * `client/` and `server/` folders. Without it — when the API is run from
 * sources — the API serves its own endpoints and the pictures only.
 */
export function mountPublicWeb(app: NestExpressApplication, parts: PublicWebParts): void {
  const logger = new Logger('PublicWeb');
  const { publicWebDir, routePages } = parts;

  (globalThis as { [ROUTE_PAGE_READER_KEY]?: RoutePageReader })[ROUTE_PAGE_READER_KEY] = routePages;
  (globalThis as { [INVITATION_READER_KEY]?: InvitationReader })[INVITATION_READER_KEY] =
    parts.invitations;
  const images = new RoutePreviewImages(parts.previewFontDir);
  // Its decompressed fonts go when the server goes: an API that is closed leaves no file behind.
  app.getHttpServer().once('close', () => {
    images.dispose();
  });
  // The fonts are made ready at start, so that the first picture is drawn as fast as the next.
  images.loadFonts().catch((error: unknown) => {
    logger.error(`The fonts of the link previews could not be loaded: ${String(error)}`);
  });
  app.use((request: Request, response: Response, next: NextFunction) => {
    const found = PREVIEW_PATH.exec(request.path);
    if (found === null || (request.method !== 'GET' && request.method !== 'HEAD')) {
      next();
      return;
    }
    void servePreview(found[1] ?? '', routePages, images, response).catch((error: unknown) => {
      next(error);
    });
  });

  if (publicWebDir === null) {
    logger.log('PUBLIC_WEB_DIR is not set: the public web is not served by this process.');
    return;
  }

  const clientDir = join(publicWebDir, 'client');
  const serverDir = join(publicWebDir, 'server');
  if (!existsSync(clientDir) || !existsSync(serverDir)) {
    throw new Error(
      `PUBLIC_WEB_DIR is ${publicWebDir}, but it holds no "client" and "server" folders. ` +
        'Build them with "pnpm --filter @promenade/mobile export:web".',
    );
  }

  app.useStaticAssets(clientDir, CLIENT_FILE_OPTIONS);

  const renderPage = loadExpoExpressAdapter().createRequestHandler({ build: serverDir });
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (isApiPath(request.path)) {
      next();
      return;
    }
    // The adapter reports its own failures through `next`.
    void renderPage(request, response, next);
  });

  logger.log(`Serving the public web from ${publicWebDir}`);
}

/**
 * The picture of a Route Page: a PNG, or — for a page that does not exist or
 * whose Route was deleted — a plain answer without one, 404 or 410, as the
 * page itself says.
 */
async function servePreview(
  pageId: string,
  routePages: RoutePageReader,
  images: RoutePreviewImages,
  response: Response,
): Promise<void> {
  const read = routePageIdSchema.safeParse(pageId).success
    ? await routePages.read(pageId)
    : ({ ok: false, code: 'planning.route-page-unknown' } as const);
  if (!read.ok) {
    response
      .status(read.code === 'planning.route-page-deleted' ? 410 : 404)
      .type('text/plain')
      .send(read.code);
    return;
  }
  const png = await images.png(read.route);
  response.status(200).set('cache-control', PREVIEW_CACHE).type('image/png').send(png);
}

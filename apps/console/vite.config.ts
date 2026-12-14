import { readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';

/** Where `pnpm dev:console` finds the API: `docker compose up` publishes it here. */
const apiOrigin = process.env['PROMENADE_API_ORIGIN'] ?? 'http://localhost:8080';

/** The glyph ranges of the names on the map, as the design system keeps them. */
const glyphsDir = fileURLToPath(new URL('../../design/assets/glyphs', import.meta.url));
const GLYPHS = '/map-files/glyphs/';

/**
 * Serves the glyph ranges the approved style of the map asks for under
 * `/map-files/glyphs/`, and puts them into the build: only tiles come over the
 * network, as in the application (ADR-0008, point 3).
 */
function mapGlyphs(): Plugin {
  const serve = (url: string | undefined): Buffer | null => {
    if (url?.startsWith(GLYPHS) !== true) return null;
    const [fontstack, range] = decodeURIComponent(
      url.slice(GLYPHS.length).split('?')[0] ?? '',
    ).split('/');
    if (
      fontstack === undefined ||
      range === undefined ||
      fontstack.includes('..') ||
      range.includes('..')
    )
      return null;
    try {
      return readFileSync(join(glyphsDir, fontstack, range));
    } catch {
      return null;
    }
  };
  const middleware = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const found = serve(request.url);
    if (found === null) {
      next();
      return;
    }
    response.setHeader('content-type', 'application/x-protobuf');
    response.end(found);
  };
  return {
    name: 'promenade-map-glyphs',
    configureServer: (server) => {
      server.middlewares.use(middleware);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(middleware);
    },
    generateBundle() {
      for (const fontstack of readdirSync(glyphsDir)) {
        for (const range of readdirSync(join(glyphsDir, fontstack))) {
          if (!range.endsWith('.pbf')) continue;
          this.emitFile({
            type: 'asset',
            fileName: `map-files/glyphs/${fontstack}/${range}`,
            source: readFileSync(join(glyphsDir, fontstack, range)),
          });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), mapGlyphs()],
  resolve: {
    // Workspace packages are bundled from their sources.
    conditions: ['@promenade/source', ...defaultClientConditions],
  },
  server: {
    port: Number(process.env['PROMENADE_CONSOLE_PORT'] ?? 5173),
    strictPort: true,
    // The console is a client of the API like any other (ADR-0025). In
    // development its requests are proxied, so no cross-origin setup is needed.
    proxy: {
      '/api': apiOrigin,
      '/health': apiOrigin,
    },
  },
  preview: {
    port: Number(process.env['PROMENADE_CONSOLE_PORT'] ?? 4173),
    strictPort: true,
    proxy: {
      '/api': apiOrigin,
      '/health': apiOrigin,
    },
  },
});

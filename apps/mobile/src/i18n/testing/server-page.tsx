import type { Catalogue } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { vi } from 'vitest';

/**
 * The request the server is answering, for the tests of the page: what
 * `expo-server` gives the document while it renders. `null` is a render with
 * no request behind it.
 */
export const serverRequest: { headers: Headers | null; answered: Headers } = {
  headers: null,
  answered: new Headers(),
};

/** What a test file passes to `vi.mock('expo-server', …)`. */
export const expoServerDouble = () => ({
  requestHeaders() {
    if (serverRequest.headers === null) {
      throw new Error('Runtime APIs can only be called during ongoing requests.');
    }
    return serverRequest.headers;
  },
  setResponseHeaders(update: (headers: Headers) => void) {
    update(serverRequest.answered);
  },
});

/** What a test file passes to `vi.mock('expo-router/html', …)`. */
export const expoRouterHtmlDouble = () => ({
  ScrollViewStyleReset: () => null,
  useServerDocumentContext: vi.fn(() => ({})),
});

/**
 * Renders a page as the server does for a request with `headers`: the
 * document of `app/+html.tsx` around the application, which stands in the
 * element the browser later takes over.
 */
export async function renderPageOnServer(
  headers: Record<string, string> | null,
  application: (catalogue?: Catalogue) => ReactNode,
): Promise<string> {
  const { default: Root } = await import('../../app/+html');
  serverRequest.headers = headers === null ? null : new Headers(headers);
  serverRequest.answered = new Headers();
  // The server has no browser around it: what the page says there may not
  // come from a `document` or a `navigator`.
  vi.stubGlobal('document', undefined);
  vi.stubGlobal('navigator', undefined);
  try {
    return renderToString(
      <Root>
        <div id="root">{application()}</div>
      </Root>,
    );
  } finally {
    vi.unstubAllGlobals();
    serverRequest.headers = null;
  }
}

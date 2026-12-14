/**
 * The `WebPages` port (ADR-0031, point 17): how the website Freshness Check
 * reads the page of a Place's own website, as a polite client — and nothing
 * else of the API reads a website.
 *
 * A reading obeys the host's robots file, identifies itself by the
 * configured name of the client (`SOURCES_USER_AGENT`: the product and the
 * project's address, never a person's) and makes one request for the page;
 * a refusal is accepted, and the client is never disguised. Its outcome is
 * one of four, which the check treats each its own way:
 *
 * - `page` — the page, its text decoded, cut at a size limit;
 * - `refused` — the robots file disallows the page, or the server answered
 *   401, 403, 429 or 451: no evidence, and no new reading before the next
 *   quarter;
 * - `gone` — the host's name does not resolve, or the page answered 404 or
 *   410: the website no longer exists, and its Place goes to the list of
 *   Places to check in person, its status unchanged (ADR-0031, point 8);
 * - `failed` — no answer in time, a server error, a broken connection, or
 *   something that is not a page: a failed reading this time, which changes
 *   nothing.
 *
 * Two adapters stand beneath it: the websites themselves (`fetch-transport.ts`),
 * and pages recorded as files and replayed with no request leaving the
 * machine (`recorded-transport.ts`), which the tests and an environment with
 * `WEBSITE_RECORDINGS` read. `testing/faulty-web-pages.ts` is its double.
 */

/** What reading a page came to. */
export type WebPageReading =
  | {
      readonly kind: 'page';
      /** The address the page was read at, after the redirects of its own host. */
      readonly address: string;
      readonly status: number;
      /** The text of the page, decoded by its declared charset, cut at the size limit. */
      readonly body: string;
    }
  | {
      readonly kind: 'refused';
      readonly address: string;
      readonly why: 'robots' | 'status';
      readonly status: number | null;
    }
  | {
      readonly kind: 'gone';
      readonly address: string;
      readonly why: 'no-such-host' | 'status';
      readonly status: number | null;
    }
  | {
      readonly kind: 'failed';
      readonly address: string;
      readonly why: 'timeout' | 'status' | 'network' | 'redirect' | 'not-a-page';
      readonly status: number | null;
    };

export interface WebPages {
  /**
   * Reads one page: the robots file of its host first, then the page once.
   * Never rejects for what the website answers — that is an outcome —; it
   * rejects with a {@link WebPagesError} only when the reading could not be
   * made at all.
   */
  read(address: string): Promise<WebPageReading>;
}
export const WEB_PAGES = Symbol('WebPages');

/** The port could not be asked: the reading was not made, and nothing is known of the website. */
export class WebPagesError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'WebPagesError';
  }
}

/** The port did not answer in time. */
export class WebPagesTimeoutError extends WebPagesError {
  constructor(message: string) {
    super(message);
    this.name = 'WebPagesTimeoutError';
  }
}

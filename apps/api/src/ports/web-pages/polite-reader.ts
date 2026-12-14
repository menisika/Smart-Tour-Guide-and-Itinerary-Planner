import { robotsAllow } from './robots.ts';
import type { PageTransport, TransportAnswer } from './transport.ts';
import type { WebPageReading, WebPages } from './web-pages.port.ts';

/** How much of a page is read: what lies beyond is cut, as a person would not scroll it. */
export const PAGE_LIMIT_BYTES = 2_000_000;
/** How much of a robots file is read. */
const ROBOTS_LIMIT_BYTES = 500_000;
/** Redirects followed within the page's own host — `http` to `https`, a missing slash — before it is given up. */
const MOST_REDIRECTS = 2;

/** Codes that refuse a client, which the check accepts (ADR-0031, point 17). */
const REFUSING = new Set([401, 403, 429, 451]);
/** Codes that say the page no longer exists. */
const GONE = new Set([404, 410]);

/** The host without a leading `www.`: `www.site.by` and `site.by` are one website. */
function siteOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, '');
}

function isPage(contentType: string | null): boolean {
  if (contentType === null) return true;
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    type === '' || type === 'text/html' || type === 'application/xhtml+xml' || type === 'text/plain'
  );
}

/**
 * The rules of reading a page (ADR-0031, point 17), over a transport: the
 * robots file of the host first — a file that is missing or refuses the
 * client allows everything, a host whose file answers a server error is
 * taken to disallow everything (RFC 9309, 2.3.1) —, then one request for
 * the page, following at most two redirects within its own host. Nothing is
 * retried: a reading that failed waits for the next run.
 */
export class PoliteReader implements WebPages {
  constructor(
    private readonly transport: PageTransport,
    private readonly userAgent: string,
  ) {}

  async read(address: string): Promise<WebPageReading> {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return { kind: 'failed', address, why: 'not-a-page', status: null };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { kind: 'failed', address, why: 'not-a-page', status: null };
    }

    const robots = await this.get(new URL('/robots.txt', url), ROBOTS_LIMIT_BYTES);
    if (robots.kind === 'no-such-host') {
      return { kind: 'gone', address, why: 'no-such-host', status: null };
    }
    if (robots.kind === 'timeout') return { kind: 'failed', address, why: 'timeout', status: null };
    if (robots.kind === 'network') return { kind: 'failed', address, why: 'network', status: null };
    let rules = '';
    if (robots.status >= 500) {
      return { kind: 'refused', address, why: 'robots', status: robots.status };
    }
    if (robots.status >= 200 && robots.status < 300) rules = robots.body;

    let at = url;
    for (let redirects = 0; ; redirects += 1) {
      if (!robotsAllow(rules, this.userAgent, `${at.pathname}${at.search}`)) {
        return { kind: 'refused', address, why: 'robots', status: null };
      }
      const answer = await this.get(at, PAGE_LIMIT_BYTES);
      if (answer.kind === 'no-such-host') {
        return { kind: 'gone', address, why: 'no-such-host', status: null };
      }
      if (answer.kind === 'timeout') {
        return { kind: 'failed', address, why: 'timeout', status: null };
      }
      if (answer.kind === 'network') {
        return { kind: 'failed', address, why: 'network', status: null };
      }
      const { status } = answer;
      if (status >= 300 && status < 400 && answer.location !== null) {
        const next = new URL(answer.location, at);
        if (redirects >= MOST_REDIRECTS || siteOf(next) !== siteOf(url)) {
          return { kind: 'failed', address, why: 'redirect', status };
        }
        at = next;
        continue;
      }
      if (status >= 200 && status < 300) {
        if (!isPage(answer.contentType)) {
          return { kind: 'failed', address, why: 'not-a-page', status };
        }
        return { kind: 'page', address: at.toString(), status, body: answer.body };
      }
      if (REFUSING.has(status)) return { kind: 'refused', address, why: 'status', status };
      if (GONE.has(status)) return { kind: 'gone', address, why: 'status', status };
      return { kind: 'failed', address, why: 'status', status };
    }
  }

  private get(url: URL, limitBytes: number): Promise<TransportAnswer> {
    return this.transport.get(url, { userAgent: this.userAgent, limitBytes });
  }
}

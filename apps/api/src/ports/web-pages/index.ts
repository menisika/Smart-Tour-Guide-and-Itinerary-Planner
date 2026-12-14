/** How the website Freshness Check reads a Place's own website: the port, never `fetch`. */
export { WebPagesModule } from './web-pages.module.ts';
export {
  WEB_PAGES,
  WebPagesError,
  WebPagesTimeoutError,
  type WebPageReading,
  type WebPages,
} from './web-pages.port.ts';
export { PoliteReader, PAGE_LIMIT_BYTES } from './polite-reader.ts';
export { RecordedTransport } from './recorded-transport.ts';
export { productToken, robotsAllow } from './robots.ts';

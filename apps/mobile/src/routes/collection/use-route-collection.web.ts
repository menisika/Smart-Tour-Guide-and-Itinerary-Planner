import { browserCollection } from './browser-collection';
import type { RouteCollection } from './collection-type';
import { routeActionSender } from './route-action-sender';

/**
 * The public web keeps saved Routes in the browser's storage and sends each
 * save, rename and delete straight to the server (the owner's decision of
 * 4 December 2026): it has no database of a device and no journal.
 */
export const webCollection = browserCollection({
  storage: () => window.localStorage,
  send: routeActionSender(),
});

/**
 * There at once. On the server that renders a page nobody saves anything: the
 * storage is read only when a Route is saved or the collection is opened.
 */
export function useRouteCollection(): RouteCollection {
  return webCollection;
}

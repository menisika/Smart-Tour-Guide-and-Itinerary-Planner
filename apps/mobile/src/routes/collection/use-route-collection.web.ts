import { useEffect } from 'react';

import { browserCollection } from './browser-collection';
import type { RouteCollection } from './collection-type';
import { routeActionSender } from './route-action-sender';
import { serverVersion } from './server-version';

/**
 * The public web keeps saved Routes in the browser's storage and sends each
 * save, rename and delete straight to the server (the owner's decision of
 * 4 December 2026): it has no database of a device and no journal. A version
 * the server applied is read back for the walking lines it drew.
 */
export const webCollection = browserCollection({
  storage: () => window.localStorage,
  send: routeActionSender(),
  read: serverVersion,
});

/**
 * There at once. On the server that renders a page nobody saves anything: the
 * storage is read only when a Route is saved or the collection is opened. In
 * the browser, what waits to be sent goes when a screen that keeps Routes
 * opens — an earlier page may have left some — and again whenever the network
 * comes back: an edit made with none reaches the server without another action.
 */
export function useRouteCollection(): RouteCollection {
  useEffect(() => {
    const sendWaiting = () => {
      void webCollection.flush();
    };
    sendWaiting();
    window.addEventListener('online', sendWaiting);
    return () => {
      window.removeEventListener('online', sendWaiting);
    };
  }, []);
  return webCollection;
}

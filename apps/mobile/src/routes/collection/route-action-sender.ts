import {
  routeActionEndpoint,
  routeEditErrorCodes,
  savedRouteErrorCodes,
  type RouteEntry,
} from '@promenade/contracts';

import { askEndpoint, type ApiAnswer } from '../../api/endpoint';
import { ensureGuest } from '../../identity';
import type { RouteActionAnswer, RouteActionSender } from './browser-collection';

/** The codes with which the server says an action will never be applied, however often it is sent. */
const FOR_GOOD: readonly string[] = [
  ...savedRouteErrorCodes,
  ...routeEditErrorCodes,
  'request.invalid',
  'request.too-large',
];

export interface RouteActionSenderParts {
  /**
   * Makes the Guest when the browser holds none, and gives a token: the first
   * save is the action the server must remember (ADR-0019, point 1). Throws
   * when no Guest can be made now.
   */
  readonly ensureGuest: () => Promise<string>;
  readonly ask: (entry: RouteEntry) => Promise<ApiAnswer<unknown>>;
}

/**
 * The web build's way to the server: each save, rename and delete goes
 * straight to `POST /api/routes/actions`, as the same entry a phone puts in its
 * journal. The Guest is made first, so that the first save creates the Guest
 * and, on the server, its one person record.
 */
export function routeActionSender(
  parts: RouteActionSenderParts = {
    ensureGuest,
    ask: (entry) => askEndpoint(routeActionEndpoint, { body: entry }),
  },
): RouteActionSender {
  return async (entry): Promise<RouteActionAnswer> => {
    try {
      await parts.ensureGuest();
    } catch {
      return 'later';
    }
    const answer = await parts.ask(entry);
    if (answer.kind === 'ok') return 'applied';
    if (answer.kind === 'refused' && FOR_GOOD.includes(answer.code)) return 'rejected';
    return 'later';
  };
}

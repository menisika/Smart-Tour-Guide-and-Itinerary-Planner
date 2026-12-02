/** Test only: Route requests in the town of `town.ts`, and stand-ins for what the service is given. */
import type { RouteRequest } from '@promenade/contracts';

import type { Transaction } from '../../../../platform/database/index.ts';
import type { RequestCaller } from '../../../../platform/http/index.ts';
import type {
  CostlyRequestClass,
  CostlyRequests,
} from '../../../../platform/rate-limits/costly-requests.ts';
import type { StoredRouteRequest } from '../../planning.api.ts';
import { onTheStreet, TOWN_ID, TUESDAY_MORNING } from './town.ts';

/**
 * Forty minutes along the street of the town on a Tuesday morning, by one
 * person with a neutral Profile: time for two of its Places, so that the
 * request has three options.
 */
export function routeRequest(change: Partial<RouteRequest> = {}): RouteRequest {
  return {
    cityId: TOWN_ID,
    travelMode: 'foot',
    members: [{ memberId: 'member-1', interests: [], dealbreakers: [], pace: 'normal' }],
    start: { kind: 'point', ...onTheStreet(0) },
    finish: { kind: 'point', ...onTheStreet(800) },
    when: { kind: 'at', startAt: TUESDAY_MORNING },
    durationSeconds: 2400,
    goInside: true,
    unusualPercent: 50,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: 'auto',
    optionNumber: 0,
    ...change,
  };
}

export const guest: RequestCaller = { personId: null, networkAddress: '192.0.2.7' };

/** The count of costly requests, recorded: what was asked, in order, and a refusal on demand. */
export class CostlyRequestsDouble implements CostlyRequests {
  readonly calls: string[] = [];
  readonly callers: RequestCaller[] = [];
  refuseCheck: Error | null = null;
  refuseCount: Error | null = null;

  check(requestClass: CostlyRequestClass, caller: RequestCaller): Promise<void> {
    this.calls.push(`check ${requestClass}`);
    this.callers.push(caller);
    return this.refuseCheck === null ? Promise.resolve() : Promise.reject(this.refuseCheck);
  }

  count(_tx: Transaction, requestClass: CostlyRequestClass, caller: RequestCaller): Promise<void> {
    this.calls.push(`count ${requestClass}`);
    this.callers.push(caller);
    return this.refuseCount === null ? Promise.resolve() : Promise.reject(this.refuseCount);
  }
}

/**
 * A unit of work and the store of Route requests over it, in memory: what is
 * written inside a unit of work that fails is not there afterwards.
 */
export class StoredRequestsDouble {
  readonly stored: StoredRouteRequest[] = [];
  /** Units of work that were opened. */
  opened = 0;
  private pending: StoredRouteRequest[] | null = null;

  readonly unitOfWork = {
    run: async <Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> => {
      this.opened += 1;
      this.pending = [];
      try {
        const result = await work({} as Transaction);
        this.stored.push(...this.pending);
        return result;
      } finally {
        this.pending = null;
      }
    },
  };

  readonly store = {
    insert: (_tx: Transaction, stored: StoredRouteRequest): Promise<void> => {
      if (this.pending === null) throw new Error('A Route request is stored in a unit of work.');
      // As the database would hold it: a copy, apart from the answer.
      this.pending.push(structuredClone(stored));
      return Promise.resolve();
    },
    read: (requestId: string): Promise<StoredRouteRequest | null> =>
      Promise.resolve(this.stored.find((one) => one.requestId === requestId) ?? null),
  };
}

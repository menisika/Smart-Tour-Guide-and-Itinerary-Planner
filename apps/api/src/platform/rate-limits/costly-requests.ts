import type { Transaction } from '../database/index.ts';
import type { RequestCaller } from '../http/index.ts';

/**
 * The classes of costly request the API counts in the database (ADR-0028,
 * point 3). A class is added here when its endpoint is built: answers to
 * an Invitation came with S1.11-01; Wish interpretation, Preparation
 * requests and e-mail codes follow.
 */
export const costlyRequestClasses = ['route-request', 'invitation-answer'] as const;
export type CostlyRequestClass = (typeof costlyRequestClasses)[number];

/**
 * Counts the costly requests of a caller, in the transaction that does the
 * work (ADR-0028, point 3; S1.1-07).
 */
export interface CostlyRequests {
  /**
   * Refuses, before the costly work starts, a caller who is already at the
   * limit of the class: it throws the same `ApiError('request.too-many', …)`
   * as {@link count}. It reads and counts nothing, so it takes no lock and
   * needs no unit of work; `count` in the unit of work that stores the result
   * stays the one exact count.
   *
   * A handler whose work is long — planning runs for up to seconds — calls
   * this first, does the work outside any transaction, and then counts in
   * the short transaction that stores what it did.
   */
  check(requestClass: CostlyRequestClass, caller: RequestCaller): Promise<void>;
  /**
   * Counts one request of the class for the caller — by the person's
   * identifier, or by the coarse prefix of the network address where no
   * person is known — in the given unit of work, so that a request that is
   * rolled back did not count.
   *
   * The request one over the limit is refused: it throws
   * `ApiError('request.too-many', …, { retryAfterSeconds })`, and the caller
   * lets it through, which rolls the unit of work back. The count is exact
   * under concurrent requests of one caller.
   */
  count(tx: Transaction, requestClass: CostlyRequestClass, caller: RequestCaller): Promise<void>;
}
export const COSTLY_REQUESTS = Symbol('CostlyRequests');

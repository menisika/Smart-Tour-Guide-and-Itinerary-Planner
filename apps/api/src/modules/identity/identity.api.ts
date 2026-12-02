import type { Transaction } from '../../platform/database/index.ts';

/**
 * The public interface of the identity module (ADR-0019; S1.1-07).
 *
 * A person is known by the identifier Firebase Authentication gave the user,
 * anonymous or not; registration upgrades the user in place, so the
 * identifier never changes. The server keeps a record of a person only from
 * the first action it must remember.
 */
export interface IdentityApi {
  /**
   * Makes sure the record of the person exists, in the unit of work of the
   * action that must be remembered — a saved Route, a Correction, an answer
   * to an Invitation. Calling it again for the same person changes nothing,
   * and two units of work that call it at once leave exactly one record.
   *
   * Asking for a Route and reading public data are not remembered actions and
   * never call it.
   */
  ensurePerson(tx: Transaction, personId: string): Promise<void>;
}
export const IDENTITY_API = Symbol('IdentityApi');

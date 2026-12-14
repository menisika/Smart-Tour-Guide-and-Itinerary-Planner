import type {
  AuditAction,
  AuditChanges,
  AuditEntityType,
  InternalRole,
} from '@promenade/contracts';

import type { Transaction } from '../../platform/database/index.ts';

/**
 * The public interface of the identity module (ADR-0019; S1.1-07, S1.3-05).
 *
 * A person is known by the identifier Firebase Authentication gave the user,
 * anonymous or not; registration upgrades the user in place, so the
 * identifier never changes. The server keeps a record of a person only from
 * the first action it must remember.
 *
 * Internal roles are granted per person here, in our database, which is
 * authoritative; they are mirrored into the person's token to shape the
 * console, and nothing reads them from there (ADR-0019, point 6).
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

/**
 * The internal roles (`ACC-7`; ADR-0019, point 6): granted per person in our
 * database, which the guard of every console endpoint reads. The endpoints
 * that grant and revoke them come with Administration (S2.0-16); until then
 * the owner's one-off job grants the first ones.
 */
export interface RolesApi {
  /** The internal roles the person holds now, in the database; none for a person it does not know. */
  rolesOf(personId: string): Promise<ReadonlySet<InternalRole>>;

  /**
   * Grants roles to a person, making the record of the person if there is
   * none (`ACC-7`): a role held already stays as it is. Writes the grant to
   * the audit log in the same unit of work, and — once it is committed —
   * mirrors the roles the person now holds into the claims of their tokens.
   * Answers the roles that were newly granted.
   */
  grantRoles(
    tx: Transaction,
    personId: string,
    roles: readonly InternalRole[],
    by: AuditActor,
  ): Promise<readonly InternalRole[]>;

  /** Takes roles from a person, as {@link grantRoles} gives them; a role not held is no change. */
  revokeRoles(
    tx: Transaction,
    personId: string,
    roles: readonly InternalRole[],
    by: AuditActor,
  ): Promise<readonly InternalRole[]>;
}
export const ROLES_API = Symbol('RolesApi');

/**
 * Who took an action: a person with an internal role, by the identifier of
 * the request's token; or the owner's one-off job that grants the first
 * roles, which acts on nobody's token.
 */
export type AuditActor =
  | { readonly kind: 'person'; readonly personId: string }
  | { readonly kind: 'job'; readonly job: string };

/** One entry of the audit log: who, what, on what, and the before and after of what changed. */
export interface AuditEntry {
  readonly actor: AuditActor;
  readonly action: AuditAction;
  readonly entity: { readonly type: AuditEntityType; readonly id: string };
  /**
   * The fields the action changed, each with its value before and after. A
   * value too large to keep — a boundary of hundreds of points — is described
   * by its size instead of copied.
   */
  readonly changes?: AuditChanges | null;
}

/** An entry as the log keeps it: with its number and the time it was written. */
export interface WrittenAuditEntry extends AuditEntry {
  readonly auditId: string;
  /** When the transaction that wrote it began: the time of the action. */
  readonly at: string;
}

/**
 * The audit log (`ACC-8`; ADR-0019, point 7): every action taken with an
 * internal role is written in the transaction of the change it describes,
 * so the entry and the change are committed together or not at all. The log
 * is append-only: the database refuses to change or remove an entry.
 */
export interface AuditLog {
  /** Writes an entry in the caller's unit of work. */
  write(tx: Transaction, entry: AuditEntry): Promise<WrittenAuditEntry>;
  /** The entries about one thing, oldest first: what Administration shows (S2.0-16), and what tests read back. */
  entriesAbout(type: AuditEntityType, id: string): Promise<readonly WrittenAuditEntry[]>;
  /** The entries written by one actor, oldest first. */
  entriesBy(actor: AuditActor): Promise<readonly WrittenAuditEntry[]>;
}
export const AUDIT_LOG = Symbol('AuditLog');

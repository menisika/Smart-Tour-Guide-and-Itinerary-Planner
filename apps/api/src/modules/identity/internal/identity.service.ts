import { Inject, Injectable, Logger } from '@nestjs/common';
import { type InternalRole, internalRoles, internalRoleSchema } from '@promenade/contracts';

import type { InternalRolesReader } from '../../../platform/auth/index.ts';
import { Database, sql, type Transaction } from '../../../platform/database/index.ts';
import {
  IDENTITY_PROVIDER,
  type IdentityProvider,
} from '../../../ports/identity-provider/index.ts';
import {
  AUDIT_LOG,
  type AuditActor,
  type AuditLog,
  type IdentityApi,
  type RolesApi,
} from '../identity.api.ts';

/** The longest identifier Firebase Authentication gives a user, and the table accepts. */
const MAX_PERSON_ID_LENGTH = 128;

/** The roles in the order of the specification, each once. */
function inOrder(roles: Iterable<InternalRole>): InternalRole[] {
  const given = new Set(roles);
  return internalRoles.filter((role) => given.has(role));
}

/**
 * The persons the server remembers (ADR-0019, points 1 and 2): one row per
 * person, written at the first remembered action and never before; and the
 * internal roles granted to them (points 6 and 7).
 */
@Injectable()
export class IdentityService implements IdentityApi, RolesApi, InternalRolesReader {
  private readonly logger = new Logger('Identity');

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(AUDIT_LOG) private readonly audit: AuditLog,
    @Inject(IDENTITY_PROVIDER) private readonly identities: IdentityProvider,
  ) {}

  async ensurePerson(tx: Transaction, personId: string): Promise<void> {
    // A caller's mistake, said here in words: the database would say it by
    // refusing the statement, which rolls the caller's whole unit of work back.
    if (personId.length === 0 || personId.length > MAX_PERSON_ID_LENGTH) {
      throw new Error(
        `A person's identifier is 1 to ${MAX_PERSON_ID_LENGTH} characters, as the identity provider gives it; got ${personId.length}.`,
      );
    }

    // "Unless it exists" is said in the statement, so a second call changes
    // nothing, and of two units of work that insert the same person at once
    // the second waits for the first and then finds the row.
    await tx.query(sql`
      insert into identity.person (person_id)
      values (${personId})
      on conflict (person_id) do nothing
    `);
  }

  async rolesOf(personId: string): Promise<ReadonlySet<InternalRole>> {
    if (personId.length === 0 || personId.length > MAX_PERSON_ID_LENGTH) return new Set();
    const found = await this.database.query<{ role: string }>(sql`
      select role
        from identity.internal_role
       where person_id = ${personId}
         and revoked_at is null
    `);
    return new Set(inOrder(found.rows.map((row) => internalRoleSchema.parse(row.role))));
  }

  async grantRoles(
    tx: Transaction,
    personId: string,
    roles: readonly InternalRole[],
    by: AuditActor,
  ): Promise<readonly InternalRole[]> {
    const wanted = inOrder(roles.map((role) => internalRoleSchema.parse(role)));
    await this.ensurePerson(tx, personId);
    const before = await this.heldIn(tx, personId);
    const granted = await tx.query<{ role: string }>(sql`
      insert into identity.internal_role (person_id, role, granted_by)
      select ${personId}, wanted.role, ${by.kind === 'person' ? by.personId : null}
        from unnest(${wanted}::text[]) as wanted(role)
      on conflict (person_id, role) where revoked_at is null do nothing
      returning role
    `);
    const added = inOrder(granted.rows.map((row) => internalRoleSchema.parse(row.role)));
    if (added.length > 0) await this.recorded(tx, 'role.grant', personId, before, by);
    this.mirrorAfterCommit(tx, personId);
    return added;
  }

  async revokeRoles(
    tx: Transaction,
    personId: string,
    roles: readonly InternalRole[],
    by: AuditActor,
  ): Promise<readonly InternalRole[]> {
    const wanted = inOrder(roles.map((role) => internalRoleSchema.parse(role)));
    const before = await this.heldIn(tx, personId);
    const revoked = await tx.query<{ role: string }>(sql`
      update identity.internal_role
         set revoked_at = greatest(now(), granted_at),
             revoked_by = ${by.kind === 'person' ? by.personId : null}
       where person_id = ${personId}
         and role = any(${wanted}::text[])
         and revoked_at is null
      returning role
    `);
    const taken = inOrder(revoked.rows.map((row) => internalRoleSchema.parse(row.role)));
    if (taken.length > 0) await this.recorded(tx, 'role.revoke', personId, before, by);
    this.mirrorAfterCommit(tx, personId);
    return taken;
  }

  /** The roles the person holds, as the unit of work sees them. */
  private async heldIn(tx: Transaction, personId: string): Promise<InternalRole[]> {
    const found = await tx.query<{ role: string }>(sql`
      select role from identity.internal_role
       where person_id = ${personId} and revoked_at is null
    `);
    return inOrder(found.rows.map((row) => internalRoleSchema.parse(row.role)));
  }

  private async recorded(
    tx: Transaction,
    action: 'role.grant' | 'role.revoke',
    personId: string,
    before: readonly InternalRole[],
    by: AuditActor,
  ): Promise<void> {
    await this.audit.write(tx, {
      actor: by,
      action,
      entity: { type: 'person', id: personId },
      changes: { roles: { before: [...before], after: await this.heldIn(tx, personId) } },
    });
  }

  /**
   * Once the roles are committed, the claims of the person's tokens say what
   * the database says. A claim that could not be set leaves the database
   * right and the console's view stale until the next change or run of the
   * job: it is logged, and the change stands.
   */
  private mirrorAfterCommit(tx: Transaction, personId: string): void {
    tx.afterCommit(async () => {
      const held = [...(await this.rolesOf(personId))];
      try {
        await this.identities.setInternalRoles(personId, held);
      } catch (error) {
        this.logger.error(
          `The roles of a person were committed and could not be mirrored into the claims of their tokens: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }
}

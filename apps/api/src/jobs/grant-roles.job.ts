import { type INestApplicationContext, Logger } from '@nestjs/common';
import { type InternalRole, internalRoleSchema, internalRoles } from '@promenade/contracts';

import type { BatchJob } from './batch-job.ts';

/** What the job needs: who an account is, and the grant itself in a unit of work of its own. */
export interface RoleGranter {
  /** The person whose account has this address, or `null` when no account has it. */
  personByAddress(address: string): Promise<string | null>;
  /** Grants the roles, writes the grant to the audit log and mirrors the roles into the person's tokens. */
  grant(personId: string, roles: readonly InternalRole[]): Promise<readonly InternalRole[]>;
}

/** The roles the owner starts with when none are named (ADR-0019; the owner holds all at the start, §2.1). */
const FIRST_ROLES: readonly InternalRole[] = ['administrator', 'curator'];

const USAGE = `Usage: job grant-roles <account> [${internalRoles.join('|')} …] — the account by the e-mail address it signs in with, or by its identifier`;

/** The account named is not one the identity provider knows. */
export class UnknownAccountError extends Error {
  constructor(account: string) {
    super(
      `No account signs in with "${account}". The person signs in to the console once first, so that the account exists. ${USAGE}`,
    );
    this.name = 'UnknownAccountError';
  }
}

/**
 * `job grant-roles`: grants the first internal roles to a person, by the
 * account they sign in with (S1.3-05; ADR-0019, point 6). The owner runs it,
 * locally and later in the cloud; the endpoints that grant and revoke roles
 * come with Administration (S2.0-16).
 *
 * Our database keeps no address of a person, so the account is found by its
 * address at the identity provider — or named by its identifier. The roles
 * are written to the database, which the console's every request is checked
 * against; the grant is written to the audit log as the job's; and the roles
 * are mirrored into the person's tokens, which the console reads to shape
 * what it shows once the person signs in again. Run again, it grants nothing
 * twice.
 *
 *     job grant-roles <account> [administrator] [curator] [moderator]
 */
export function createGrantRolesJob(
  granterOf: (app: INestApplicationContext) => RoleGranter,
): BatchJob {
  return {
    name: 'grant-roles',
    description: `grant internal roles to the person of an account: ${USAGE.slice(7)}`,

    async run(app, args) {
      const [account, ...named] = args;
      if (account === undefined || account.trim() === '') throw new Error(USAGE);
      const roles: InternalRole[] = [];
      for (const word of named.length === 0 ? FIRST_ROLES : named) {
        const role = internalRoleSchema.safeParse(word);
        if (!role.success) throw new Error(`"${word}" is no internal role. ${USAGE}`);
        if (!roles.includes(role.data)) roles.push(role.data);
      }

      const granter = granterOf(app);
      const personId = account.includes('@')
        ? await granter.personByAddress(account.trim())
        : account.trim();
      if (personId === null) throw new UnknownAccountError(account);

      const granted = await granter.grant(personId, roles);
      const logger = new Logger('grant-roles');
      logger.log(
        granted.length === 0
          ? `The account holds ${roles.join(', ')} already; nothing was granted.`
          : `Granted ${granted.join(', ')} to the account; the grant is in the audit log, and the roles reach the console at the next sign-in.`,
      );
    },
  };
}

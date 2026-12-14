import type { InternalRole } from '@promenade/contracts';

import type { InternalRolesReader } from '../internal-roles.ts';

/**
 * Who holds which internal role, in memory: what the guard asks, for tests
 * that start the API with no database. Nobody holds a role until one is
 * granted here.
 */
export class InMemoryInternalRoles implements InternalRolesReader {
  private readonly held = new Map<string, Set<InternalRole>>();
  /** How often the guard asked, and for whom. */
  readonly asked: string[] = [];

  grant(personId: string, ...roles: readonly InternalRole[]): this {
    this.held.set(personId, new Set([...(this.held.get(personId) ?? []), ...roles]));
    return this;
  }

  revoke(personId: string): void {
    this.held.delete(personId);
  }

  rolesOf(personId: string): Promise<ReadonlySet<InternalRole>> {
    this.asked.push(personId);
    return Promise.resolve(new Set(this.held.get(personId) ?? []));
  }
}

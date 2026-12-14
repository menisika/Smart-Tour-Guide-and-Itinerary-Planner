import type { InternalRole } from '@promenade/contracts';

/**
 * Who holds which internal role, as the guard asks it on every request to an
 * internal endpoint (ADR-0019, point 6). The identity module answers from its
 * database and binds this token; the platform names only the question, so
 * that it imports no module.
 *
 * An API with nothing bound here — a test that starts part of it — refuses
 * every internal endpoint to everyone, as it did before roles existed.
 */
export interface InternalRolesReader {
  /** The roles the person holds now; none for a person the database does not know. */
  rolesOf(personId: string): Promise<ReadonlySet<InternalRole>>;
}
export const INTERNAL_ROLES = Symbol('InternalRolesReader');

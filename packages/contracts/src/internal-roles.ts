/**
 * The internal roles (`ACC-7`; ADR-0019, point 6): granted per person in our
 * database, several to one person, and mirrored into the person's token as a
 * custom claim. The database is authoritative — the API checks it on every
 * console request — and the claim only shapes what the console shows.
 */
import { z } from 'zod';

/**
 * The three internal roles of the specification (§2.1). A Moderator exists
 * from S1 and has no powers until S2, when Complaints come.
 */
export const internalRoles = ['curator', 'moderator', 'administrator'] as const;
export const internalRoleSchema = z.enum(internalRoles);
export type InternalRole = z.infer<typeof internalRoleSchema>;

/** The custom claim of a token that mirrors a person's roles: `{ "roles": ["curator"] }`. */
export const INTERNAL_ROLES_CLAIM = 'roles';

/**
 * The roles a token's claims name, in the order of {@link internalRoles}; a
 * value that is not a role is left out, and a claim that is not a list names
 * none. It shapes an interface only: the API never trusts it.
 */
export function rolesOfClaims(claims: Readonly<Record<string, unknown>>): InternalRole[] {
  const claimed = claims[INTERNAL_ROLES_CLAIM];
  if (!Array.isArray(claimed)) return [];
  return internalRoles.filter((role) => claimed.includes(role));
}

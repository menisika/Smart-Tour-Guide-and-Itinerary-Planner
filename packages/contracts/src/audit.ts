/**
 * The audit log (`ACC-8`; ADR-0019, point 7): every action taken with an
 * internal role is written — who, what, when, on what — in the transaction
 * of the change it describes, and never changed or removed afterwards.
 *
 * The API writes it (the identity module) and Administration reads it
 * (S2.0-16). These are the actions it knows; a step that adds an action to
 * the console adds its code here, and its test that reads it back.
 */
import { z } from 'zod';

/** What was done, as one code per kind of action. */
export const auditActions = [
  /** Internal roles granted to a person, by the owner's one-off job or by an Administrator. */
  'role.grant',
  /** Internal roles taken from a person. */
  'role.revoke',
  /** Attributes of a Place edited by a Curator, together. */
  'place.edit',
  /** A Place hidden from every city version. */
  'place.hide',
  /** A hidden Place given back to city versions. */
  'place.unhide',
  /** A Venue selected for Routes (`PLC-6`). */
  'place.venue-select',
  /** A Venue's selection taken back. */
  'place.venue-deselect',
  /** A Place added to its city's list of Key Places. */
  'place.key-add',
  /** A Place taken off its city's list of Key Places. */
  'place.key-remove',
  /** A Place merged into another (`PLC-11`). */
  'place.merge',
  /** Records of Sources split off a Place into another (`PLC-11`). */
  'place.split',
  /** A Place that moved closed, and its Dossier re-linked to the Place it is now. */
  'place.move',
  /** A change of a Place undone (`PLC-12`). */
  'place.undo',
] as const;
export const auditActionSchema = z.enum(auditActions);
export type AuditAction = z.infer<typeof auditActionSchema>;

/** What an entry is about: the kind of thing and its identifier — a person whose roles changed, a Place. */
export const auditEntityTypes = ['person', 'place'] as const;
export const auditEntityTypeSchema = z.enum(auditEntityTypes);
export type AuditEntityType = z.infer<typeof auditEntityTypeSchema>;

/** The before and after of what an action changed, by field; a large value is described, not copied. */
export const auditChangesSchema = z.record(
  z.string().min(1).max(160),
  z.strictObject({ before: z.json(), after: z.json() }),
);
export type AuditChanges = z.infer<typeof auditChangesSchema>;

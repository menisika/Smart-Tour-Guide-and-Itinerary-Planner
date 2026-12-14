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
  /** A Place confirmed as it stands, from the list of Places to check in person (ADR-0031, point 19). */
  'place.confirm',
  /** A Proposed Change accepted (`PLC-13`). */
  'change.accept',
  /** A Proposed Change rejected; its origin does not propose the value again. */
  'change.reject',
  /** A Proposed Change edited and accepted: the Curator's value. */
  'change.edit-accept',
  /** Every Proposed Change of a low-risk group accepted at once (ADR-0031, point 13). */
  'change.accept-group',
  /** A held run released: its changes are applied (ADR-0031, point 12). */
  'run.release',
  /** A held run discarded: nothing of it is applied. */
  'run.discard',
  /** A doubtful pair decided as one Place: the record is linked to it (ADR-0030, point 7). */
  'match.same',
  /** A doubtful pair decided as two different things, remembered. */
  'match.different',
  /** A Freshness Check switched on. */
  'check.switch-on',
  /** A Freshness Check switched off. */
  'check.switch-off',
  /** How often a Freshness Check runs, changed. */
  'check.interval',
  /** A Freshness Check started by hand. */
  'check.start',
  /** Hours a website showed, entered by a Curator with the fragment as evidence. */
  'website.enter-hours',
  /** A fragment of a website dismissed. */
  'website.dismiss',
] as const;
export const auditActionSchema = z.enum(auditActions);
export type AuditAction = z.infer<typeof auditActionSchema>;

/**
 * What an entry is about: the kind of thing and its identifier — a person
 * whose roles changed, a Place, a held run, a group of the queue, a doubtful
 * pair, a Freshness Check, a reading of a website.
 */
export const auditEntityTypes = [
  'person',
  'place',
  'held-run',
  'change-group',
  'doubtful-match',
  'freshness-check',
  'website-reading',
] as const;
export const auditEntityTypeSchema = z.enum(auditEntityTypes);
export type AuditEntityType = z.infer<typeof auditEntityTypeSchema>;

/** The before and after of what an action changed, by field; a large value is described, not copied. */
export const auditChangesSchema = z.record(
  z.string().min(1).max(160),
  z.strictObject({ before: z.json(), after: z.json() }),
);
export type AuditChanges = z.infer<typeof auditChangesSchema>;

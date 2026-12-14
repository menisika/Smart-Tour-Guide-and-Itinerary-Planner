/**
 * Notifications (ADR-0020; `NTF-1`): what a module asks to tell someone, as
 * an intent written to the outbox of the notifications module in the
 * transaction of the change that causes it, and delivered through the
 * `Notifier` port after that transaction commits — or by the hourly tick,
 * when a channel failed or the intent is due later.
 *
 * A payload carries the minimum: what happened and where to look (point 4).
 * Never a position, and never free text another person wrote (`NFR-17`).
 */
import { z } from 'zod';

const identifierSchema = z.string().min(1).max(128);
const instantSchema = z.iso.datetime({ offset: true });

/**
 * Who is told. `administrators` is the address the configuration names for
 * the alerts of the base (`PROMENADE_ALERT_EMAIL`): `identity.person` holds
 * no address of a person before S1.8-01.
 */
export const notificationRecipientSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('administrators') }),
]);
export type NotificationRecipient = z.infer<typeof notificationRecipientSchema>;

/** A path of the console, where the person told looks: `/changes/held/12`. */
const consolePathSchema = z
  .string()
  .min(1)
  .max(256)
  .regex(/^\/[A-Za-z0-9/_.-]*$/, 'a path of the console');

/**
 * A run of the base held for a Curator (ADR-0031, point 12): it would have
 * closed more Places than the set limit, or changed more than the set share
 * of the Places of an area, and nothing of it was applied.
 */
export const runHeldPayloadSchema = z.strictObject({
  heldRunId: identifierSchema,
  /** The country or region the run read. */
  regionId: identifierSchema,
  /** The Freshness Check that ran it; `null` for a gathering started by hand. */
  checkId: identifierSchema.nullable(),
  /** How many Places it would have closed, and the limit. */
  closures: z.strictObject({ would: z.int().min(0), limit: z.int().min(0) }),
  /** The area it would have changed the largest share of, per mille, and the limit; `null` when none passed it. */
  area: z
    .strictObject({
      areaId: identifierSchema,
      wouldPerMille: z.int().min(0).max(1000),
      limitPerMille: z.int().min(0).max(1000),
    })
    .nullable(),
  /** Where the Curator answers it. */
  consolePath: consolePathSchema,
});
export type RunHeldPayload = z.infer<typeof runHeldPayloadSchema>;

/** The kinds of notification, each with its payload. */
export const notificationKinds = ['run-held'] as const;
export const notificationKindSchema = z.enum(notificationKinds);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

/**
 * An intent to notify, as a module hands it to the outbox. `dueAt` delays it
 * to a time — a reminder (ADR-0020, point 5), delivered by the first hourly
 * tick after it; without it, it is due at once.
 */
export const notificationIntentSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('run-held'),
    recipient: notificationRecipientSchema,
    payload: runHeldPayloadSchema,
    dueAt: instantSchema.optional(),
  }),
]);
export type NotificationIntent = z.infer<typeof notificationIntentSchema>;

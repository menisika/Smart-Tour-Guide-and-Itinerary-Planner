import { z } from 'zod';

/**
 * The distances and limits of the routing table of ADR-0031, point 11 — the
 * rules themselves are code (`changes/change-records.ts`, `decideOffer`).
 * The days a record may be gone from the extract before its Place is closed
 * for good are in the table of signals, which is data
 * (`apps/api/data/status-signals.json`).
 */
export interface RoutingSettings {
  /**
   * A record of the map whose point is farther than this from the Place it
   * is linked to has moved (ADR-0031, point 10; §4.3): the Place is closed,
   * and a new one is made of the record. Nearer, the Place keeps its
   * identifier and its point moves with the record (ADR-0030, point 13).
   * Only a Place drawn as a point moves; a Territory is redrawn, not moved.
   */
  readonly moveDistanceMeters: number;
}

/**
 * A starting value: the reach of matching by position and name, where a
 * likeness of names counts half (ADR-0030, point 7). A café redrawn from a
 * point to the outline of its building stays well within it.
 */
export const defaultRoutingSettings: RoutingSettings = { moveDistanceMeters: 250 };

/**
 * How much one run may change before it is held for a Curator (ADR-0031,
 * point 12): data, `apps/api/data/run-limits.json`, read by
 * `gatheringFiles.readRunLimits`. A run that would close more than
 * `closures` Places, or change more than `areaShare.perMille` per mille of
 * the Places of an area — where it changes at least
 * `areaShare.minimumPlaces` of them — applies nothing.
 */
export const runLimitsSchema = z.strictObject({
  about: z.string().optional(),
  closures: z.int().min(0),
  areaShare: z.strictObject({
    perMille: z.int().min(0).max(1000),
    minimumPlaces: z.int().min(0),
  }),
});
export type RunLimits = z.infer<typeof runLimitsSchema>;

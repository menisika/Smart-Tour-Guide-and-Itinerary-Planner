import type { PlaceReferrers } from '../../places.api.ts';
import type { GatheringReport } from '../gathering/places-gathering.ts';

/**
 * What the job of a released run does (`job held-run-release`; ADR-0031,
 * point 12): the gathering of its country again, on the snapshots in force —
 * the held run's —, the limits lifted for it, and the run marked released in
 * the same unit of work. The queue implements it; it stands apart from
 * {@link ChangeQueueApi} so that the interface of the module names no type of
 * the gathering.
 */
export interface HeldRunReleaser {
  applyRelease(heldRunId: string, referrers: PlaceReferrers, now: Date): Promise<GatheringReport>;
}
export const HELD_RUN_RELEASER = Symbol('HeldRunReleaser');

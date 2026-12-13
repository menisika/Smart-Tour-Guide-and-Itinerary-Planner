import type { PositionFix } from '@promenade/triggers';

/**
 * The location session of an Outing (ADR-0005, point 4; `OUT-1`): positions
 * are read only between the explicit Start of an Outing and its pause or end,
 * under the "while using the app" permission, and keep arriving with the
 * screen locked.
 *
 * This interface is all the rest of the application knows of it, so that a
 * native module can take its place if the device check (S1.3-11) finds the
 * documented session of Expo wanting (ADR-0005, point 7).
 */
export interface LocationSession {
  /**
   * Called by the Start tap of an Outing, and by nothing else: asks for the
   * foreground permission — never "always" — and starts delivering fixes,
   * with the session that keeps them coming while the screen is locked.
   */
  start(): Promise<SessionStart>;
  /** At pause or at the end of the Outing: no more fixes, and the session is released. */
  stop(): Promise<void>;
  /** The stream of fixes, in the order they come. Returns what stops the listening. */
  onFix(listener: (fix: PositionFix) => void): () => void;
  /** What the session says while it runs, for the log of the device check. */
  onNotice(listener: (notice: SessionNotice) => void): () => void;
}

/**
 * How a Start went:
 *
 * - `started` — fixes are coming. `locked` says whether they keep coming with
 *   the screen locked (the documented session started), or only while the
 *   application is in front, and why;
 * - `refused` — the person did not allow the location;
 * - `failed` — the source would not start, and why.
 */
export type SessionStart =
  | {
      readonly kind: 'started';
      readonly locked: true;
    }
  | {
      readonly kind: 'started';
      readonly locked: false;
      readonly reason: string;
    }
  | { readonly kind: 'refused' }
  | { readonly kind: 'failed'; readonly reason: string };

/** Something the session reports while it runs: an error of the source, or what became of its background part. */
export interface SessionNotice {
  readonly kind: 'error' | 'background';
  readonly detail: string;
}

/** The radius reported for a fix that came with none: worse than any limit, so that it never starts a Story. */
export const UNKNOWN_ACCURACY_METERS = 1000;

import type { KeptProfile } from './kept-profile';

/**
 * Where the Profile of this device lies between two runs of the application:
 * the device database on a phone (`device-profile-keeping.ts`), the local
 * storage of the browser on the web (`browser-profile-keeping.ts`). Nothing
 * of it leaves the device from here; a Profile reaches the server only as
 * the member of a Route request (`member-of-profile.ts`).
 */
export interface ProfileKeeping {
  /**
   * What is kept; `null` while the person has not been through the set-up.
   * It fails when the place cannot be read.
   */
  readonly read: () => Promise<KeptProfile | null>;
  /** Keeps `kept` in place of what was there. It fails when the place refuses it. */
  readonly write: (kept: KeptProfile) => Promise<void>;
  /**
   * Tells `changed` when what is kept was written from elsewhere — another
   * tab of the browser — and gives back what stops the telling.
   */
  readonly watch?: (changed: () => void) => () => void;
}

/**
 * - `opening` — the place is being opened: the device database, on a phone;
 * - `open` — `keeping` reads and writes;
 * - `none` — the device has nowhere to keep a Profile: its database did not
 *   open. The Profile is the neutral one, the set-up counts as skipped, and
 *   what the person sets holds until the application is closed.
 */
export type ProfileKeepingState =
  | { readonly status: 'opening' }
  | { readonly status: 'open'; readonly keeping: ProfileKeeping }
  | { readonly status: 'none' };

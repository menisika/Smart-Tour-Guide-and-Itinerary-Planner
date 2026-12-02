/**
 * The person's choice of the language of the interface (`PRF-7`), wherever it
 * is kept: in the data of the device, in a cookie of the browser, and — from
 * `S1.1-09` — in the Profile.
 */
export interface StoredChoice {
  /** `pending` while the place the choice is kept in has not been read yet. */
  readonly status: 'pending' | 'known';
  /** The code of the language chosen; `null` when the person follows the device. */
  readonly chosen: string | null;
  /** Keeps a new choice, or forgets it with `null`. It holds at once, before it is written. */
  readonly store: (code: string | null) => void;
}

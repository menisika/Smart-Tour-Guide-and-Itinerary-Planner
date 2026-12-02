import type { Persistence } from 'firebase/auth';

import type { FirebaseSdk } from './firebase-sdk';

/**
 * Where the person of this device is kept between two runs of the
 * application: the device database on a phone (`device-keeping.ts`), the
 * browser's own stores on the web (`browser-keeping.ts`).
 */
export interface GuestKeeping {
  /** `false` where nobody acts and nothing is kept: a page being rendered on the server. */
  readonly present: () => boolean;
  /**
   * Whether this device may be holding a person, answered without Firebase.
   * `false` is certain; `true` is settled by Firebase once it has started.
   */
  readonly mayHoldPerson: () => Promise<boolean>;
  /** The store Firebase is started with, so that it keeps its user there. */
  readonly persistence: (auth: FirebaseSdk['auth']) => Persistence | Persistence[];
  /** Told, once Firebase has started, whether the device holds a person. It does not fail. */
  readonly note: (holdsPerson: boolean) => Promise<void>;
}

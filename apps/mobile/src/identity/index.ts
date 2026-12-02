import { firebaseConfiguration } from './firebase-configuration';
import { loadFirebaseSdk } from './firebase-sdk';
import { createGuestIdentity } from './guest-identity';
import { guestKeeping } from './guest-keeping';

/**
 * The person of this device, for the rest of the application.
 *
 * Importing this file loads no Firebase, makes no request and creates no
 * user — on a phone, in a browser and on the server that renders a page.
 */
const identity = createGuestIdentity({
  configuration: firebaseConfiguration,
  keeping: guestKeeping,
  loadSdk: loadFirebaseSdk,
});

/**
 * To be called right before every action the server must remember — a saved
 * Route, a Correction, an answer to an Invitation. Signs in anonymously when
 * the device holds no user yet, and gives a token that is good to send now.
 *
 * @throws {GuestUnavailableError}
 */
export const ensureGuest = (): Promise<string> => identity.ensureGuest();

/**
 * The token of the user the device already holds, for the `Authorization`
 * header of a request; `null` when it holds none. It never creates a user
 * and never throws.
 */
export const currentToken = (): Promise<string | null> => identity.currentToken();

export { GuestInDeviceDatabase } from './GuestInDeviceDatabase';
export { GuestUnavailableError, type GuestUnavailableReason } from './guest-identity';

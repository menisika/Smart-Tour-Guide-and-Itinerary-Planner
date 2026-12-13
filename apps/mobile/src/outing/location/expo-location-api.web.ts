import type { DeviceLocationApi } from './device-location-session';

/**
 * The browser runs no Outing (ADR-0007, point 1; `OUT-20`): the location of an
 * Outing is a session of the application on a phone. Every call refuses.
 */
const refusal = () => new Error('An Outing runs in the application on a phone.');

export const expoLocationApi: DeviceLocationApi = {
  requestForegroundPermission: () => Promise.resolve({ granted: false }),
  watchPositions: () => {
    throw refusal();
  },
  startBackgroundSession: () => Promise.reject(refusal()),
  stopBackgroundSession: () => Promise.resolve(),
  startLockedUpdates: () => Promise.reject(refusal()),
  describeBackground: () => 'none: a browser',
  stopLeftovers: () => Promise.resolve([]),
};

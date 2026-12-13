import {
  BackgroundSessionState,
  defineLocationTask,
  Location,
  LocationProfile,
  LocationUpdatesHandle,
} from 'expo-location/next';
import { Platform } from 'react-native';

import type { DeviceLocationApi, PlatformPosition } from './device-location-session';

/**
 * `expo-location/next` (Expo SDK pinned, ADR-0005, point 4) as the location
 * session uses it. The profile is navigation on foot: high accuracy and a fix
 * about every second.
 *
 * On iOS the positions that keep coming with the screen locked are delivered
 * to a task of `expo-task-manager`, which has to be defined in the global scope
 * of a module read at the start of the application — this one is, through the
 * root layout (`leftover-session.ts`) — not when the Outing starts. It is
 * defined on Android too, where nothing starts it: Android reads the watcher
 * with its foreground service, since the delivery to a task needs the
 * "always" permission there. Should the task not be defined, the session falls
 * back to the positions of the application in front and says why in the log.
 */
const TASK_NAME = 'promenade-outing-location';
const PROFILE = LocationProfile.OTHER_NAVIGATION;

const task: {
  onPosition: ((position: PlatformPosition) => void) | null;
  onError: ((message: string) => void) | null;
  /** Why the task could not be defined, when it could not. */
  undefinedBecause: string | null;
} = { onPosition: null, onError: null, undefinedBecause: null };

try {
  defineLocationTask({
    taskName: TASK_NAME,
    onPosition: (position) => task.onPosition?.(position),
    onError: (error) => task.onError?.(error.message),
  });
} catch (error) {
  task.undefinedBecause = error instanceof Error ? error.message : String(error);
}

export const expoLocationApi: DeviceLocationApi = {
  requestForegroundPermission: async () => {
    const answer = await Location.requestForegroundPermissions();
    return { granted: answer.granted };
  },

  watchPositions: (onPosition, onError) => {
    const handle = Location.watchPosition({
      profile: PROFILE,
      onPosition,
      onError: (error) => {
        onError(`${error.code}: ${error.message}`);
      },
    });
    return {
      stop: () => {
        handle.dispose();
        return Promise.resolve();
      },
    };
  },

  startBackgroundSession: async ({ title, body }) => {
    await Location.ensureBackgroundSessionStarted({
      notificationTitle: title,
      notificationBody: body,
      // Swiping the application away ends the session with it.
      stopOnTaskRemoved: true,
    });
  },

  stopBackgroundSession: async () => {
    await Location.stopBackgroundSession();
  },

  startLockedUpdates: async (onPosition, onError) => {
    if (task.undefinedBecause !== null) throw new Error(task.undefinedBecause);
    task.onPosition = onPosition;
    task.onError = onError;
    const handle = new LocationUpdatesHandle(TASK_NAME).withProfile(PROFILE);
    await handle.start();
    return {
      stop: async () => {
        task.onPosition = null;
        task.onError = null;
        await handle.stop();
      },
    };
  },

  stopLeftovers: async () => {
    const stopped: string[] = [];
    if (Platform.OS === 'android') {
      if (Location.getBackgroundSessionStatus().state !== BackgroundSessionState.NOT_RUNNING) {
        await Location.stopBackgroundSession();
        stopped.push('the location foreground service');
      }
    } else if (task.undefinedBecause === null) {
      const handle = new LocationUpdatesHandle(TASK_NAME);
      if (await handle.hasStarted()) {
        await handle.stop();
        stopped.push('the live updates of a task');
      }
    }
    return stopped;
  },

  describeBackground: () => {
    if (Platform.OS !== 'android') return 'live updates with a background activity session';
    const status = Location.getBackgroundSessionStatus();
    return `${status.state}, unthrottled ${String(status.unthrottled)}, provider ${Location.getSelectedLocationProviderName()}`;
  },
};

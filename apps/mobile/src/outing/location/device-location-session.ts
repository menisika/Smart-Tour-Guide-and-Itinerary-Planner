import type { PositionFix } from '@promenade/triggers';

import { listeners } from '../listeners';
import {
  type LocationSession,
  type SessionNotice,
  type SessionStart,
  UNKNOWN_ACCURACY_METERS,
} from './location-session';

/** A position as the platform gives it: the shape of `expo-location/next`. */
export interface PlatformPosition {
  readonly coordinates: { readonly latitude: number; readonly longitude: number };
  readonly horizontalAccuracy: number | null;
  readonly timestamp: number;
}

/** Something that delivers positions until it is stopped. */
export interface PositionStream {
  stop(): Promise<void>;
}

/**
 * The part of the platform's location the session uses. The application binds
 * it to `expo-location/next` (`expo-location-api.ts`); a test binds it to a
 * double, which is how it is shown that nothing asks for the location before
 * the Start of an Outing.
 */
export interface DeviceLocationApi {
  /** Asks for the foreground ("while using the app") permission. There is no call for "always". */
  requestForegroundPermission(): Promise<{ readonly granted: boolean }>;
  /** Positions while the application is in front; on Android, also behind it once the background session runs. */
  watchPositions(
    onPosition: (position: PlatformPosition) => void,
    onError: (message: string) => void,
  ): PositionStream;
  /**
   * Android: the location foreground service that keeps the positions coming
   * with the screen locked. Started while the application is in front.
   */
  startBackgroundSession(notice: { readonly title: string; readonly body: string }): Promise<void>;
  stopBackgroundSession(): Promise<void>;
  /**
   * iOS: positions from `CLLocationUpdate.liveUpdates` with a background
   * activity session, which keep coming with the screen locked under the
   * foreground permission. Rejects when this build cannot run it.
   */
  startLockedUpdates(
    onPosition: (position: PlatformPosition) => void,
    onError: (message: string) => void,
  ): Promise<PositionStream>;
  /** What the platform says of its background session, for the log. */
  describeBackground(): string;
  /**
   * Stops what a session left running when its application was killed —
   * Android restarts its foreground service when the application next comes
   * to the front, iOS keeps live updates registered — and says what it
   * stopped: none of it is an Outing in progress (`OUT-1`).
   */
  stopLeftovers(): Promise<readonly string[]>;
}

/** A position of the platform as the trigger rules read it. */
export function fixOf(position: PlatformPosition): PositionFix {
  return {
    timestampMs: position.timestamp,
    latitude: position.coordinates.latitude,
    longitude: position.coordinates.longitude,
    accuracyMeters: position.horizontalAccuracy ?? UNKNOWN_ACCURACY_METERS,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface DeviceSessionOptions {
  readonly platform: 'ios' | 'android';
  /** The words of the notification Android shows while the session runs. */
  readonly notification: { readonly title: string; readonly body: string };
}

/**
 * The documented session of Expo (ADR-0005, point 4): on Android, the position
 * watcher with the location foreground service; on iOS, live updates with a
 * background activity session. Both under the foreground permission alone.
 * Nothing is asked of the platform until `start`.
 */
export function createDeviceLocationSession(
  api: DeviceLocationApi,
  options: DeviceSessionOptions,
): LocationSession {
  const fixes = listeners<PositionFix>();
  const notices = listeners<SessionNotice>();
  let streams: PositionStream[] = [];
  let backgroundStarted = false;

  const deliver = (position: PlatformPosition) => {
    fixes.emit(fixOf(position));
  };
  const report = (message: string) => {
    notices.emit({ kind: 'error', detail: message });
  };

  const stop = async () => {
    const stopping = streams;
    streams = [];
    for (const stream of stopping) {
      try {
        await stream.stop();
      } catch (error) {
        report(messageOf(error));
      }
    }
    if (backgroundStarted) {
      backgroundStarted = false;
      try {
        await api.stopBackgroundSession();
      } catch (error) {
        report(messageOf(error));
      }
    }
  };

  const start = async (): Promise<SessionStart> => {
    if (streams.length > 0) return { kind: 'started', locked: true };

    const permission = await api.requestForegroundPermission();
    if (!permission.granted) return { kind: 'refused' };

    if (options.platform === 'ios') {
      try {
        streams = [await api.startLockedUpdates(deliver, report)];
        return { kind: 'started', locked: true };
      } catch (error) {
        // The locked session cannot run in this build: positions come while
        // the application is in front, and the log says why.
        try {
          streams = [api.watchPositions(deliver, report)];
        } catch (watchError) {
          return { kind: 'failed', reason: messageOf(watchError) };
        }
        return { kind: 'started', locked: false, reason: messageOf(error) };
      }
    }

    try {
      streams = [api.watchPositions(deliver, report)];
    } catch (error) {
      return { kind: 'failed', reason: messageOf(error) };
    }
    try {
      await api.startBackgroundSession(options.notification);
      backgroundStarted = true;
      notices.emit({ kind: 'background', detail: api.describeBackground() });
      return { kind: 'started', locked: true };
    } catch (error) {
      return { kind: 'started', locked: false, reason: messageOf(error) };
    }
  };

  return {
    start,
    stop,
    onFix: (listener) => fixes.add(listener),
    onNotice: (listener) => notices.add(listener),
  };
}

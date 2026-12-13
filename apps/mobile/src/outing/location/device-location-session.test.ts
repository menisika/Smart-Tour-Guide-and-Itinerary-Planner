import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createDeviceLocationSession,
  type DeviceLocationApi,
  fixOf,
  type PlatformPosition,
} from './device-location-session';
import { UNKNOWN_ACCURACY_METERS } from './location-session';

const NOTIFICATION = { title: 'Outing', body: 'Stories start as you arrive.' };

function position(timestamp: number, accuracy: number | null = 5): PlatformPosition {
  return {
    coordinates: { latitude: 10, longitude: -30 },
    horizontalAccuracy: accuracy,
    timestamp,
  };
}

/** A double of the platform that records every call, in order. */
function platformDouble(
  answers: { granted?: boolean; backgroundFails?: boolean; lockedFails?: boolean } = {},
) {
  const calls: string[] = [];
  const notifications: unknown[] = [];
  let deliver: ((position: PlatformPosition) => void) | null = null;
  const stopped = (name: string) => () => {
    calls.push(name);
    return Promise.resolve();
  };
  const api: DeviceLocationApi = {
    requestForegroundPermission: () => {
      calls.push('permission');
      return Promise.resolve({ granted: answers.granted ?? true });
    },
    watchPositions: (onPosition) => {
      calls.push('watch');
      deliver = onPosition;
      return { stop: stopped('watch stopped') };
    },
    startBackgroundSession: (notification) => {
      calls.push('background');
      notifications.push(notification);
      return answers.backgroundFails === true
        ? Promise.reject(new Error('promotion did not complete'))
        : Promise.resolve();
    },
    stopBackgroundSession: stopped('background stopped'),
    startLockedUpdates: (onPosition) => {
      calls.push('locked');
      if (answers.lockedFails === true) return Promise.reject(new Error('no task manager'));
      deliver = onPosition;
      return Promise.resolve({ stop: stopped('locked stopped') });
    },
    describeBackground: () => 'PROMOTED',
    stopLeftovers: () => {
      calls.push('leftovers');
      return Promise.resolve([]);
    },
  };
  return {
    api,
    calls,
    notifications,
    deliver: (value: PlatformPosition) => deliver?.(value),
  };
}

describe('the location session asks for nothing before the Start of an Outing (OUT-1)', () => {
  it.each(['android', 'ios'] as const)(
    '%s: making it and listening to it asks nothing',
    (platform) => {
      const { api, calls } = platformDouble();
      const session = createDeviceLocationSession(api, { platform, notification: NOTIFICATION });
      session.onFix(() => undefined);
      session.onNotice(() => undefined);

      expect(calls).toEqual([]);
    },
  );

  it.each(['android', 'ios'] as const)(
    '%s: stopping before a Start asks nothing',
    async (platform) => {
      const { api, calls } = platformDouble();
      await createDeviceLocationSession(api, { platform, notification: NOTIFICATION }).stop();

      expect(calls).toEqual([]);
    },
  );

  it('the permission is the first thing asked at the Start, and a refusal asks nothing more', async () => {
    const { api, calls } = platformDouble({ granted: false });
    const session = createDeviceLocationSession(api, {
      platform: 'android',
      notification: NOTIFICATION,
    });

    expect(await session.start()).toEqual({ kind: 'refused' });
    expect(calls).toEqual(['permission']);
  });

  it('no source of the application asks for the location "always"', () => {
    const root = join(import.meta.dirname, '../..');
    const files: string[] = [];
    const walk = (folder: string) => {
      for (const name of readdirSync(folder)) {
        const path = join(folder, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts')) files.push(path);
      }
    };
    walk(root);

    const asking = files.filter((file) =>
      /requestBackgroundPermissions|requestBackgroundPermissionsAsync|ACCESS_BACKGROUND_LOCATION/.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(asking).toEqual([]);

    const app = JSON.parse(readFileSync(join(root, '../app.json'), 'utf8')) as {
      expo: { plugins: unknown[] };
    };
    const location = app.expo.plugins.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-location',
    ) as [string, Record<string, unknown>] | undefined;
    expect(location?.[1]).toMatchObject({
      isAndroidForegroundServiceEnabled: true,
      isIosBackgroundLocationEnabled: true,
    });
    expect(location?.[1].isAndroidBackgroundLocationEnabled).not.toBe(true);
  });
});

describe('on Android: the watcher, and the location foreground service', () => {
  it('starts both at the Start and stops both at the end', async () => {
    const { api, calls, notifications } = platformDouble();
    const session = createDeviceLocationSession(api, {
      platform: 'android',
      notification: NOTIFICATION,
    });

    expect(await session.start()).toEqual({ kind: 'started', locked: true });
    expect(notifications).toEqual([NOTIFICATION]);
    await session.stop();
    expect(calls).toEqual([
      'permission',
      'watch',
      'background',
      'watch stopped',
      'background stopped',
    ]);
  });

  it('delivers each position as a fix, in order', async () => {
    const platform = platformDouble();
    const session = createDeviceLocationSession(platform.api, {
      platform: 'android',
      notification: NOTIFICATION,
    });
    const fixes: unknown[] = [];
    session.onFix((fix) => fixes.push(fix));
    await session.start();
    platform.deliver(position(1000));
    platform.deliver(position(2000, null));

    expect(fixes).toEqual([
      { timestampMs: 1000, latitude: 10, longitude: -30, accuracyMeters: 5 },
      { timestampMs: 2000, latitude: 10, longitude: -30, accuracyMeters: UNKNOWN_ACCURACY_METERS },
    ]);
  });

  it('says why when the service would not start, and keeps the positions of the application in front', async () => {
    const platform = platformDouble({ backgroundFails: true });
    const session = createDeviceLocationSession(platform.api, {
      platform: 'android',
      notification: NOTIFICATION,
    });
    const fixes: unknown[] = [];
    session.onFix((fix) => fixes.push(fix));

    expect(await session.start()).toEqual({
      kind: 'started',
      locked: false,
      reason: 'promotion did not complete',
    });
    platform.deliver(position(1000));
    expect(fixes).toHaveLength(1);
  });
});

describe('on iOS: live updates with a background activity session', () => {
  it('starts the locked updates, and stops them at the end', async () => {
    const { api, calls } = platformDouble();
    const session = createDeviceLocationSession(api, {
      platform: 'ios',
      notification: NOTIFICATION,
    });

    expect(await session.start()).toEqual({ kind: 'started', locked: true });
    await session.stop();
    expect(calls).toEqual(['permission', 'locked', 'locked stopped']);
  });

  it('falls back to the positions of the application in front, and says why', async () => {
    const { api, calls } = platformDouble({ lockedFails: true });
    const session = createDeviceLocationSession(api, {
      platform: 'ios',
      notification: NOTIFICATION,
    });

    expect(await session.start()).toEqual({
      kind: 'started',
      locked: false,
      reason: 'no task manager',
    });
    expect(calls).toEqual(['permission', 'locked', 'watch']);
  });
});

describe('a fix of the platform', () => {
  it('keeps the time, the position and the accuracy, and reads no accuracy as uncertain', () => {
    expect(fixOf(position(7, 12.5))).toEqual({
      timestampMs: 7,
      latitude: 10,
      longitude: -30,
      accuracyMeters: 12.5,
    });
    expect(fixOf(position(7, null)).accuracyMeters).toBe(UNKNOWN_ACCURACY_METERS);
  });
});

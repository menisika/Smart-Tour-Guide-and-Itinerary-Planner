import { afterEach, describe, expect, it, vi } from 'vitest';

import { firebaseConfiguration } from './firebase-configuration';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('firebaseConfiguration', () => {
  it('names the project and the emulator the build was given', () => {
    vi.stubEnv('EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'demo-test');
    vi.stubEnv('EXPO_PUBLIC_FIREBASE_API_KEY', 'test-key');
    vi.stubEnv('EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL', 'http://emulator.test:9099');

    expect(firebaseConfiguration()).toEqual({
      projectId: 'demo-test',
      apiKey: 'test-key',
      authEmulatorUrl: 'http://emulator.test:9099',
    });
  });

  it('talks to the real service when no emulator is named', () => {
    vi.stubEnv('EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'demo-test');
    vi.stubEnv('EXPO_PUBLIC_FIREBASE_API_KEY', 'test-key');
    vi.stubEnv('EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL', '');

    expect(firebaseConfiguration()).toMatchObject({ authEmulatorUrl: null });
  });

  it.each(['EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'EXPO_PUBLIC_FIREBASE_API_KEY'])(
    'is absent when the build was not given %s',
    (missing) => {
      vi.stubEnv('EXPO_PUBLIC_FIREBASE_PROJECT_ID', 'demo-test');
      vi.stubEnv('EXPO_PUBLIC_FIREBASE_API_KEY', 'test-key');
      vi.stubEnv(missing, '');

      expect(firebaseConfiguration()).toBeNull();
    },
  );
});

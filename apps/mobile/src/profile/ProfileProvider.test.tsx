// @vitest-environment jsdom
/// <reference types="node" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { currentToken, ensureGuest } from '../identity';
import type { DeviceDatabaseState } from '../storage/device-database';
import { DeviceDatabaseContext } from '../storage/DeviceDatabaseContext';
import { migrate } from '../storage/migrate';
import { openNodeDatabase } from '../storage/testing/node-sqlite';
import { PROFILE_STORAGE_KEY } from './browser-profile-keeping';
import { useDeviceProfileKeeping } from './device-profile-keeping';
import { neutralProfile, type Profile } from './profile.types';
import { ProfileProvider, useProfile, useSetUpPending } from './ProfileProvider';

// Saving a Profile is no action the server remembers: the identity is watched, not used.
vi.mock('../identity', () => ({ ensureGuest: vi.fn(), currentToken: vi.fn() }));

const profile: Profile = {
  interests: { history: 'like', nightlife: 'dislike' },
  dealbreakers: ['no-stairs'],
  pace: 'brisk',
  storyLanguage: 'en',
};

/** The provider as a phone has it: over the database of the device. */
function OnPhone({ children }: { readonly children: ReactNode }) {
  return <ProfileProvider keeping={useDeviceProfileKeeping()}>{children}</ProfileProvider>;
}

const onPhone = (state: DeviceDatabaseState) =>
  function Phone({ children }: { readonly children: ReactNode }) {
    return (
      <DeviceDatabaseContext value={state}>
        <OnPhone>{children}</OnPhone>
      </DeviceDatabaseContext>
    );
  };

const useRead = () => ({ ...useProfile(), pending: useSetUpPending() });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('the Profile of a phone', () => {
  let directory: string;
  let path: string;
  const network = vi.fn(() => Promise.reject(new TypeError('Network request failed')));

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'promenade-profile-'));
    path = join(directory, 'promenade.db');
    // The network is off in every test of the phone.
    network.mockClear();
    vi.stubGlobal('fetch', network);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  async function opened(): Promise<DeviceDatabaseState & { status: 'ready' }> {
    const database = openNodeDatabase(path);
    const schemaVersion = await migrate(database);
    return { status: 'ready', database, schemaVersion };
  }

  it('is loading, with the neutral Profile, while the device database opens', () => {
    const { result } = renderHook(useRead, { wrapper: onPhone({ status: 'opening' }) });

    expect(result.current.state).toBe('loading');
    expect(result.current.profile).toEqual(neutralProfile);
    // Nobody is sent to the set-up on a guess.
    expect(result.current.pending).toBe(false);
  });

  it('finds no Profile on a new device: the set-up is pending', async () => {
    const { result } = renderHook(useRead, { wrapper: onPhone(await opened()) });

    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.setUp).toBe('pending');
    expect(result.current.pending).toBe(true);
    expect(result.current.profile).toEqual(neutralProfile);
  });

  it("keeps a Guest's Profile on the device and reads it after a restart, with the network off", async () => {
    const first = renderHook(useRead, { wrapper: onPhone(await opened()) });
    await waitFor(() => {
      expect(first.result.current.state).toBe('ready');
    });

    await act(() => first.result.current.save(profile, 'done'));
    expect(first.result.current.profile).toEqual(profile);
    expect(first.result.current.setUp).toBe('done');
    expect(first.result.current.pending).toBe(false);
    first.unmount();

    // The application is started again: the same file, still no network.
    const second = renderHook(useRead, { wrapper: onPhone(await opened()) });
    await waitFor(() => {
      expect(second.result.current.state).toBe('ready');
    });
    expect(second.result.current.profile).toEqual(profile);
    expect(second.result.current.setUp).toBe('done');

    expect(network).not.toHaveBeenCalled();
  });

  it('sends nothing and makes no Guest when a Profile is saved', async () => {
    const { result } = renderHook(useRead, { wrapper: onPhone(await opened()) });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });

    await act(() => result.current.save(profile, 'done'));
    await act(() => result.current.save(neutralProfile, 'skipped'));

    expect(network).not.toHaveBeenCalled();
    expect(ensureGuest).not.toHaveBeenCalled();
    expect(currentToken).not.toHaveBeenCalled();
  });

  it('shows a saved Profile at once, before it is written', async () => {
    const { result } = renderHook(useRead, { wrapper: onPhone(await opened()) });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });

    let written: Promise<void> = Promise.resolve();
    act(() => {
      written = result.current.save(profile, 'done');
    });
    expect(result.current.profile).toEqual(profile);
    await act(() => written);
  });

  it('keeps the Profile saved last when two are saved one after another', async () => {
    const state = await opened();
    const { result, unmount } = renderHook(useRead, { wrapper: onPhone(state) });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });

    await act(async () => {
      const one = result.current.save(profile, 'done');
      const two = result.current.save({ ...profile, pace: 'relaxed' }, 'done');
      await Promise.all([one, two]);
    });
    unmount();

    const again = renderHook(useRead, { wrapper: onPhone(state) });
    await waitFor(() => {
      expect(again.result.current.state).toBe('ready');
    });
    expect(again.result.current.profile.pace).toBe('relaxed');
  });

  it('treats a device that cannot open its database as a skipped set-up', async () => {
    const { result } = renderHook(useRead, {
      wrapper: onPhone({ status: 'failed', error: new Error('the file did not open') }),
    });

    expect(result.current.state).toBe('ready');
    expect(result.current.setUp).toBe('skipped');
    expect(result.current.pending).toBe(false);
    expect(result.current.profile).toEqual(neutralProfile);

    // What the person sets holds until the application is closed.
    await act(() => result.current.save(profile, 'done'));
    expect(result.current.profile).toEqual(profile);
  });

  it('treats a database whose Profile cannot be read as a skipped set-up', async () => {
    // A file that was never brought to the structure of this version.
    const database = openNodeDatabase(path);
    const { result } = renderHook(useRead, {
      wrapper: onPhone({ status: 'ready', database, schemaVersion: 0 }),
    });

    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.setUp).toBe('skipped');
    expect(result.current.profile).toEqual(neutralProfile);

    // The write fails and says so; the Profile holds all the same.
    let failure: unknown;
    await act(async () => {
      failure = await result.current.save(profile, 'done').catch((error: unknown) => error);
    });
    expect(failure).toBeInstanceOf(Error);
    expect(result.current.profile).toEqual(profile);
  });

  it('writes a Profile saved while the database was opening once it is open', async () => {
    let state: DeviceDatabaseState = { status: 'opening' };
    const { result, rerender, unmount } = renderHook(useRead, {
      wrapper: ({ children }: { readonly children: ReactNode }) => (
        <DeviceDatabaseContext value={state}>
          <OnPhone>{children}</OnPhone>
        </DeviceDatabaseContext>
      ),
    });

    await act(() => result.current.save(profile, 'done'));
    expect(result.current.profile).toEqual(profile);

    const ready = await opened();
    state = ready;
    rerender();
    await waitFor(async () => {
      expect(
        await ready.database.getFirstAsync<{ pace: string }>('SELECT pace FROM profile', []),
      ).toEqual({ pace: 'brisk' });
    });
    unmount();
  });
});

describe('the Profile of a browser', () => {
  // With no place named, the provider takes the one of the web.
  const inBrowser = ({ children }: { readonly children: ReactNode }) => (
    <ProfileProvider>{children}</ProfileProvider>
  );

  it('finds no Profile in a browser that was never set up', async () => {
    const { result } = renderHook(useRead, { wrapper: inBrowser });

    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.setUp).toBe('pending');
    expect(result.current.pending).toBe(true);
  });

  it('keeps the Profile in the local storage, where the next page finds it', async () => {
    const first = renderHook(useRead, { wrapper: inBrowser });
    await waitFor(() => {
      expect(first.result.current.state).toBe('ready');
    });
    await act(() => first.result.current.save(profile, 'done'));
    first.unmount();

    expect(JSON.parse(window.localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null')).toEqual({
      profile,
      setUp: 'done',
    });

    const second = renderHook(useRead, { wrapper: inBrowser });
    await waitFor(() => {
      expect(second.result.current.state).toBe('ready');
    });
    expect(second.result.current.profile).toEqual(profile);
    expect(second.result.current.setUp).toBe('done');
  });

  it('follows a Profile changed in another tab', async () => {
    const { result } = renderHook(useRead, { wrapper: inBrowser });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    await act(() => result.current.save(profile, 'done'));

    const elsewhere = { profile: { ...profile, pace: 'relaxed' }, setUp: 'done' };
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(elsewhere));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: PROFILE_STORAGE_KEY }));
    });

    await waitFor(() => {
      expect(result.current.profile.pace).toBe('relaxed');
    });
  });

  it('treats a browser that refuses its storage as a skipped set-up', async () => {
    const refusal = new DOMException('The operation is insecure.', 'SecurityError');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw refusal;
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw refusal;
    });

    const { result } = renderHook(useRead, { wrapper: inBrowser });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.setUp).toBe('skipped');
    expect(result.current.pending).toBe(false);

    let failure: unknown;
    await act(async () => {
      failure = await result.current.save(profile, 'done').catch((error: unknown) => error);
    });
    expect(failure).toBeInstanceOf(Error);
    expect(result.current.profile).toEqual(profile);
  });

  it('reads what an older page left in the storage without failing', async () => {
    window.localStorage.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        setUp: 'done',
        profile: { interests: { history: 'like', gone: 'like' }, dealbreakers: 'none', pace: 7 },
      }),
    );

    const { result } = renderHook(useRead, { wrapper: inBrowser });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
    expect(result.current.profile).toEqual({ ...neutralProfile, interests: { history: 'like' } });
    expect(result.current.setUp).toBe('done');
  });

  it('is loading, with the neutral Profile, on the server that renders a page', () => {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ profile, setUp: 'done' }));
    function Said() {
      const { state, setUp, profile: shown } = useProfile();
      return <output>{JSON.stringify({ state, setUp, pending: useSetUpPending(), shown })}</output>;
    }

    const page = renderToString(
      <ProfileProvider>
        <Said />
      </ProfileProvider>,
    );

    expect(page.replaceAll('&quot;', '"')).toContain(
      JSON.stringify({ state: 'loading', setUp: 'skipped', pending: false, shown: neutralProfile }),
    );
  });
});

describe('the Profile outside its provider', () => {
  it('is the neutral Profile of a skipped set-up, and saving keeps nothing', async () => {
    const { result } = renderHook(useRead);

    expect(result.current.state).toBe('ready');
    expect(result.current.setUp).toBe('skipped');
    expect(result.current.profile).toEqual(neutralProfile);
    await act(() => result.current.save(profile, 'done'));
    expect(result.current.profile).toEqual(neutralProfile);
  });
});

// @vitest-environment jsdom
/// <reference types="node" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrate } from '../storage/migrate';
import { openNodeDatabase } from '../storage/testing/node-sqlite';
import { readDeviceProfile, writeDeviceProfile } from './device-profile';
import { neutralProfile, type Profile } from './profile.types';
import { generatedProfiles } from './testing/generated-profiles';

const profile: Profile = {
  interests: { history: 'like', architecture: 'like', nightlife: 'dislike' },
  dealbreakers: ['no-stairs', 'no-paid-entry'],
  pace: 'relaxed',
  storyLanguage: 'en',
};

describe('the Profile in the device database', () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'promenade-profile-'));
    path = join(directory, 'promenade.db');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(directory, { recursive: true, force: true });
  });

  it('holds no Profile on a new device: the set-up is still to come', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);

    expect(await readDeviceProfile(database)).toBeNull();
    database.close();
  });

  it("reads a Guest's Profile from the device with the network off", async () => {
    // The network is off: anything that asks for it fails, and is counted.
    const network = vi.fn(() => Promise.reject(new TypeError('Network request failed')));
    vi.stubGlobal('fetch', network);
    vi.stubGlobal('XMLHttpRequest', function XMLHttpRequest() {
      void network();
      throw new TypeError('Network request failed');
    });

    const first = openNodeDatabase(path);
    await migrate(first);
    await writeDeviceProfile(first, { profile, setUp: 'done' });
    first.close();

    // The application is started again, still with no network.
    const second = openNodeDatabase(path);
    await migrate(second);
    expect(await readDeviceProfile(second)).toEqual({ profile, setUp: 'done' });
    second.close();

    expect(network).not.toHaveBeenCalled();
  });

  it('keeps the neutral Profile of a skipped set-up apart from no Profile at all', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    await writeDeviceProfile(database, { profile: neutralProfile, setUp: 'skipped' });

    expect(await readDeviceProfile(database)).toEqual({
      profile: neutralProfile,
      setUp: 'skipped',
    });
    database.close();
  });

  it('holds one Profile: a second one takes the place of the first', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    await writeDeviceProfile(database, { profile, setUp: 'done' }, new Date(1_000));
    await writeDeviceProfile(
      database,
      { profile: { ...neutralProfile, pace: 'brisk' }, setUp: 'done' },
      new Date(2_000),
    );

    expect(await readDeviceProfile(database)).toEqual({
      profile: { ...neutralProfile, pace: 'brisk' },
      setUp: 'done',
    });
    expect(
      await database.getAllAsync<{ id: number; updated_at: string }>(
        'SELECT id, updated_at FROM profile',
        [],
      ),
    ).toEqual([{ id: 1, updated_at: new Date(2_000).toISOString() }]);
    database.close();
  });

  it('gives back every generated Profile as it was kept', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    for (const generated of generatedProfiles(1, 3)) {
      await writeDeviceProfile(database, { profile: generated, setUp: 'done' });
      const back = await readDeviceProfile(database);

      expect(back?.profile.interests).toEqual(generated.interests);
      expect(new Set(back?.profile.dealbreakers)).toEqual(new Set(generated.dealbreakers));
      expect(back?.profile.pace).toBe(generated.pace);
      expect(back?.profile.storyLanguage).toBe(generated.storyLanguage);
    }
    database.close();
  });

  it('reads a row written by another version of the lists without failing', async () => {
    const database = openNodeDatabase(path);
    await migrate(database);
    await database.runAsync(
      `INSERT INTO profile (id, set_up, interests, dealbreakers, pace, story_language, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
      [
        'done',
        '{"history":"like","a-theme-of-another-version":"dislike"}',
        'not a list',
        'sprint',
        'be-tarask',
        new Date(0).toISOString(),
      ],
    );

    expect(await readDeviceProfile(database)).toEqual({
      profile: {
        interests: { history: 'like' },
        dealbreakers: [],
        pace: 'normal',
        storyLanguage: 'be-tarask',
      },
      setUp: 'done',
    });
    database.close();
  });

  it('fails where the database has no place for a Profile', async () => {
    const database = openNodeDatabase(path);

    await expect(readDeviceProfile(database)).rejects.toThrow();
    database.close();
  });
});

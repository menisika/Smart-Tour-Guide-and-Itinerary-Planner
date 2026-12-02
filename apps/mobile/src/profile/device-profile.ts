import type { SqlDatabase } from '../storage/sql-database';
import { profileOf, setUpOf, type KeptProfile } from './kept-profile';

interface ProfileRow {
  readonly set_up: string;
  readonly interests: string;
  readonly dealbreakers: string;
  readonly pace: string;
  readonly story_language: string | null;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not what was written here: that part of the Profile is the neutral one.
    return null;
  }
}

/**
 * The Profile the device database holds (`profile`, step 2 of the
 * migrations); `null` while the person has not been through the set-up.
 * Nothing but the file on the device is asked: it reads the same with the
 * network off.
 */
export async function readDeviceProfile(database: SqlDatabase): Promise<KeptProfile | null> {
  const row = await database.getFirstAsync<ProfileRow>(
    'SELECT set_up, interests, dealbreakers, pace, story_language FROM profile WHERE id = 1',
    [],
  );
  if (row === null) return null;
  return {
    setUp: setUpOf(row.set_up),
    profile: profileOf({
      interests: parsed(row.interests),
      dealbreakers: parsed(row.dealbreakers),
      pace: row.pace,
      storyLanguage: row.story_language,
    }),
  };
}

/** Keeps the Profile in the device database, in place of the one that was there. */
export async function writeDeviceProfile(
  database: SqlDatabase,
  kept: KeptProfile,
  now: Date = new Date(),
): Promise<void> {
  const { profile } = kept;
  await database.runAsync(
    `INSERT INTO profile (id, set_up, interests, dealbreakers, pace, story_language, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       set_up = excluded.set_up,
       interests = excluded.interests,
       dealbreakers = excluded.dealbreakers,
       pace = excluded.pace,
       story_language = excluded.story_language,
       updated_at = excluded.updated_at`,
    [
      kept.setUp,
      JSON.stringify(profile.interests),
      JSON.stringify(profile.dealbreakers),
      profile.pace,
      profile.storyLanguage,
      now.toISOString(),
    ],
  );
}

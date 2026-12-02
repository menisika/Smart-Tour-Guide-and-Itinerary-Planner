import {
  dealbreakers,
  localeCodeSchema,
  paces,
  themeIds,
  type Dealbreaker,
  type ThemeId,
} from '@promenade/contracts';

import type { Profile, ProfileSetUp } from './profile.types';

/** A Profile as it lies where the device keeps it, with how the set-up ended. */
export interface KeptProfile {
  readonly profile: Profile;
  readonly setUp: Exclude<ProfileSetUp, 'pending'>;
}

/** What a place of keeping gives back: every part as it was found, checked by nobody yet. */
export interface FoundProfile {
  readonly interests: unknown;
  readonly dealbreakers: unknown;
  readonly pace: unknown;
  readonly storyLanguage: unknown;
}

const isPace = (value: unknown): value is Profile['pace'] =>
  (paces as readonly unknown[]).includes(value);

/**
 * The Profile that `found` holds, whatever wrote it. The lists of themes and
 * of Dealbreakers are data of `contracts` and may change between two versions
 * of the application: what the lists of this version do not have is dropped,
 * a theme marked twice counts once, and what is left stands in the order of
 * the lists. A pace this version does not know is the normal one.
 */
export function profileOf(found: FoundProfile): Profile {
  const marked: Readonly<Record<string, unknown>> =
    typeof found.interests === 'object' && found.interests !== null
      ? (found.interests as Readonly<Record<string, unknown>>)
      : {};
  const interests: Partial<Record<ThemeId, 'like' | 'dislike'>> = {};
  for (const themeId of themeIds) {
    const attitude = Object.hasOwn(marked, themeId) ? marked[themeId] : undefined;
    if (attitude === 'like' || attitude === 'dislike') interests[themeId] = attitude;
  }

  const ruledOut: readonly unknown[] = Array.isArray(found.dealbreakers) ? found.dealbreakers : [];
  const kept: Dealbreaker[] = dealbreakers.filter((dealbreaker) => ruledOut.includes(dealbreaker));

  const language = localeCodeSchema.safeParse(found.storyLanguage);

  return {
    interests,
    dealbreakers: kept,
    pace: isPace(found.pace) ? found.pace : 'normal',
    storyLanguage: language.success ? language.data : null,
  };
}

/** How the set-up ended, as it was kept: anything but `done` is a set-up that was skipped. */
export function setUpOf(found: unknown): KeptProfile['setUp'] {
  return found === 'done' ? 'done' : 'skipped';
}

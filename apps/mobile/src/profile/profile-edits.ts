import {
  dealbreakers,
  themeIds,
  type Dealbreaker,
  type LocaleCode,
  type ThemeId,
} from '@promenade/contracts';

import type { Profile } from './profile.types';

/** How a person stands to a theme (`PRF-2`). */
export type Taste = 'like' | 'neutral' | 'dislike';

/** How the person stands to `themeId`: a theme the Profile does not name is neutral. */
export function tasteOf(profile: Profile, themeId: ThemeId): Taste {
  return profile.interests[themeId] ?? 'neutral';
}

/** What a tap on a theme makes of it: liked, then not interesting, then neutral again. */
export function nextTaste(taste: Taste): Taste {
  return taste === 'neutral' ? 'like' : taste === 'like' ? 'dislike' : 'neutral';
}

/** The Profile with `themeId` standing as `taste`. */
export function withTaste(profile: Profile, themeId: ThemeId, taste: Taste): Profile {
  const interests: Partial<Record<ThemeId, 'like' | 'dislike'>> = {};
  for (const one of themeIds) {
    const stands = one === themeId ? taste : tasteOf(profile, one);
    if (stands !== 'neutral') interests[one] = stands;
  }
  return { ...profile, interests };
}

/** The Profile with the Dealbreaker set or lifted; the list keeps the order of `contracts`. */
export function withDealbreaker(profile: Profile, dealbreaker: Dealbreaker, on: boolean): Profile {
  return {
    ...profile,
    dealbreakers: dealbreakers.filter((one) =>
      one === dealbreaker ? on : profile.dealbreakers.includes(one),
    ),
  };
}

export function withPace(profile: Profile, pace: Profile['pace']): Profile {
  return { ...profile, pace };
}

/** The Profile with Stories told in `storyLanguage`; `null` follows the language of the interface. */
export function withStoryLanguage(profile: Profile, storyLanguage: LocaleCode | null): Profile {
  return { ...profile, storyLanguage };
}

/** How many themes the person likes and how many not: what the Profile says of its Interests in a row. */
export function tasteCounts(profile: Profile): { liked: number; disliked: number } {
  const attitudes = Object.values(profile.interests);
  return {
    liked: attitudes.filter((attitude) => attitude === 'like').length,
    disliked: attitudes.filter((attitude) => attitude === 'dislike').length,
  };
}

// @vitest-environment jsdom
import { dealbreakers, themeIds } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { profileOf, setUpOf } from './kept-profile';
import {
  tasteCounts,
  nextTaste,
  tasteOf,
  withDealbreaker,
  withPace,
  withStoryLanguage,
  withTaste,
} from './profile-edits';
import { neutralProfile } from './profile.types';
import { generatedProfiles } from './testing/generated-profiles';

describe('changing a Profile', () => {
  it('turns a theme by taps: liked, not interested, neutral again', () => {
    expect(nextTaste('neutral')).toBe('like');
    expect(nextTaste('like')).toBe('dislike');
    expect(nextTaste('dislike')).toBe('neutral');
  });

  it('marks one theme and leaves the others as they were', () => {
    const liked = withTaste(neutralProfile, 'history', 'like');
    const both = withTaste(liked, 'nightlife', 'dislike');

    expect(both.interests).toEqual({ history: 'like', nightlife: 'dislike' });
    expect(tasteOf(both, 'history')).toBe('like');
    expect(tasteOf(both, 'nature')).toBe('neutral');
    expect(tasteCounts(both)).toEqual({ liked: 1, disliked: 1 });
    // A neutral theme is not named at all.
    expect(withTaste(both, 'history', 'neutral').interests).toEqual({ nightlife: 'dislike' });
    expect(neutralProfile.interests).toEqual({});
  });

  it('sets and lifts a Dealbreaker, each once, in the order of the list', () => {
    const last = dealbreakers.at(-1) ?? 'no-alcohol';
    const first = dealbreakers[0];
    const two = withDealbreaker(withDealbreaker(neutralProfile, last, true), first, true);

    expect(two.dealbreakers).toEqual([first, last]);
    expect(withDealbreaker(two, first, true).dealbreakers).toEqual([first, last]);
    expect(withDealbreaker(two, last, false).dealbreakers).toEqual([first]);
  });

  it('changes the pace and the language of Stories and nothing else', () => {
    const profile = withTaste(neutralProfile, 'views', 'like');

    expect(withPace(profile, 'brisk')).toEqual({ ...profile, pace: 'brisk' });
    expect(withStoryLanguage(profile, 'en')).toEqual({ ...profile, storyLanguage: 'en' });
    expect(withStoryLanguage(withStoryLanguage(profile, 'en'), null)).toEqual(profile);
  });
});

describe('a Profile as it was kept', () => {
  it('comes back as it was written, for every generated Profile', () => {
    for (const profile of generatedProfiles(4, 7)) {
      const kept: unknown = JSON.parse(JSON.stringify(profile));
      const back = profileOf(kept as Parameters<typeof profileOf>[0]);

      expect(back.interests).toEqual(profile.interests);
      expect(new Set(back.dealbreakers)).toEqual(new Set(profile.dealbreakers));
      expect(back.pace).toBe(profile.pace);
      expect(back.storyLanguage).toBe(profile.storyLanguage);
    }
  });

  it('drops what the lists of this version do not have, and keeps the rest', () => {
    const back = profileOf({
      interests: { history: 'like', 'a-theme-of-another-version': 'like', nature: 'adores' },
      dealbreakers: ['no-stairs', 'no-such-dealbreaker', 'no-stairs', 'no-alcohol'],
      pace: 'sprint',
      storyLanguage: 'not a language',
    });

    expect(back).toEqual({
      interests: { history: 'like' },
      dealbreakers: ['no-alcohol', 'no-stairs'],
      pace: 'normal',
      storyLanguage: null,
    });
  });

  it('is the neutral Profile when nothing that was kept can be read', () => {
    for (const nothing of [null, undefined, 'text', 7, []]) {
      expect(
        profileOf({
          interests: nothing,
          dealbreakers: nothing,
          pace: nothing,
          storyLanguage: nothing,
        }),
      ).toEqual(neutralProfile);
    }
  });

  it('keeps the code of a language as an open string', () => {
    const found = { interests: {}, dealbreakers: [], pace: 'normal' };
    expect(profileOf({ ...found, storyLanguage: 'be-tarask' }).storyLanguage).toBe('be-tarask');
  });

  it('reads every theme and every Dealbreaker of the lists', () => {
    const all = profileOf({
      interests: Object.fromEntries(themeIds.map((themeId) => [themeId, 'dislike'])),
      dealbreakers: [...dealbreakers].reverse(),
      pace: 'relaxed',
      storyLanguage: null,
    });

    expect(Object.keys(all.interests)).toEqual([...themeIds]);
    expect(all.dealbreakers).toEqual([...dealbreakers]);
  });

  it('counts anything but a finished set-up as a skipped one', () => {
    expect(setUpOf('done')).toBe('done');
    expect(setUpOf('skipped')).toBe('skipped');
    expect(setUpOf('pending')).toBe('skipped');
    expect(setUpOf(null)).toBe('skipped');
  });
});

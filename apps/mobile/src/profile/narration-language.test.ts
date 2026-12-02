// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { narrationLanguage } from './narration-language';
import { withStoryLanguage } from './profile-edits';
import { neutralProfile } from './profile.types';

describe('the language of the Narration of a Story', () => {
  const available = ['ru', 'en'];

  it('changes for the next Story played when the Story language of the Profile is switched', () => {
    const before = withStoryLanguage(neutralProfile, 'ru');
    const first = narrationLanguage({ profile: before, interfaceLanguage: 'ru', available });

    // The person switches the language of Stories while the first Story is told.
    const after = withStoryLanguage(before, 'en');
    const next = narrationLanguage({ profile: after, interfaceLanguage: 'ru', available });

    expect(first).toBe('ru');
    expect(next).toBe('en');
  });

  it('is chosen apart from the language of the interface', () => {
    const profile = withStoryLanguage(neutralProfile, 'en');

    expect(narrationLanguage({ profile, interfaceLanguage: 'ru', available })).toBe('en');
    // Switching the interface leaves the Stories as they were.
    expect(narrationLanguage({ profile, interfaceLanguage: 'en', available })).toBe('en');
    expect(
      narrationLanguage({
        profile: withStoryLanguage(profile, 'ru'),
        interfaceLanguage: 'en',
        available,
      }),
    ).toBe('ru');
  });

  it('follows the language of the interface while the person has chosen none', () => {
    expect(narrationLanguage({ profile: neutralProfile, interfaceLanguage: 'en', available })).toBe(
      'en',
    );
    expect(narrationLanguage({ profile: neutralProfile, interfaceLanguage: 'ru', available })).toBe(
      'ru',
    );
  });

  it('falls back to the interface, then to what the Story has, when the chosen language is missing', () => {
    const profile = withStoryLanguage(neutralProfile, 'be');

    expect(narrationLanguage({ profile, interfaceLanguage: 'en', available })).toBe('en');
    expect(narrationLanguage({ profile, interfaceLanguage: 'pl', available })).toBe('ru');
    expect(narrationLanguage({ profile, interfaceLanguage: 'pl', available: ['en'] })).toBe('en');
  });

  it('takes the same language in another form of its tag, and gives the tag of the Story', () => {
    const profile = withStoryLanguage(neutralProfile, 'be');

    expect(
      narrationLanguage({ profile, interfaceLanguage: 'ru', available: ['ru', 'be-tarask'] }),
    ).toBe('be-tarask');
    expect(
      narrationLanguage({
        profile: withStoryLanguage(neutralProfile, 'EN'),
        interfaceLanguage: 'ru',
        available: ['ru', 'en'],
      }),
    ).toBe('en');
    // The very tag wins over a relative of it.
    expect(
      narrationLanguage({
        profile: withStoryLanguage(neutralProfile, 'be-tarask'),
        interfaceLanguage: 'ru',
        available: ['be', 'be-tarask'],
      }),
    ).toBe('be-tarask');
  });

  it('is null for a Story that has no Narration', () => {
    expect(
      narrationLanguage({ profile: neutralProfile, interfaceLanguage: 'ru', available: [] }),
    ).toBeNull();
  });
});

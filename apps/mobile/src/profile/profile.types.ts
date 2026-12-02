import type { Dealbreaker, LocaleCode, RequestMember, ThemeId } from '@promenade/contracts';

/**
 * The Profile of the person of this device (`PRF-1…5`, `PRF-7`), as the
 * device keeps it and as the request reads it (S1.1-09).
 *
 * The language of the interface is not here: it is a setting of the device
 * (`i18n/stored-choice`), chosen apart from the language of Stories.
 */
export interface Profile {
  /** How the person stands to a theme; a theme that is not here is neutral. */
  readonly interests: Readonly<Partial<Record<ThemeId, 'like' | 'dislike'>>>;
  /** What a Route never breaks, in the order of `dealbreakers` of `contracts`. */
  readonly dealbreakers: readonly Dealbreaker[];
  readonly pace: RequestMember['pace'];
  /** The language Stories are told in; `null` follows the language of the interface. */
  readonly storyLanguage: LocaleCode | null;
}

/** What a skipped set-up yields: every theme neutral, no Dealbreaker, normal pace. */
export const neutralProfile: Profile = {
  interests: {},
  dealbreakers: [],
  pace: 'normal',
  storyLanguage: null,
};

/**
 * Whether the person has been through the set-up of the first launch:
 * `pending` until they finished or skipped it. A device that cannot say —
 * its database did not open — is treated as `skipped`, so that nobody is
 * asked twice.
 */
export type ProfileSetUp = 'pending' | 'done' | 'skipped';

/** The Profile of this device, for a screen. */
export interface ProfileOfDevice {
  /** `loading` until the device has been read; the Profile is the neutral one meanwhile. */
  readonly state: 'loading' | 'ready';
  readonly profile: Profile;
  readonly setUp: ProfileSetUp;
  /** Keeps the Profile on the device; with the network off as with it on. */
  save(profile: Profile, setUp: Exclude<ProfileSetUp, 'pending'>): Promise<void>;
}

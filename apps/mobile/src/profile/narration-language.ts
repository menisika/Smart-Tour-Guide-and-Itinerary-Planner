import type { LocaleCode } from '@promenade/contracts';

import type { Profile } from './profile.types';

const primary = (code: string): string => (code.split('-')[0] ?? code).toLowerCase();

/** The language of `available` that is `wanted`: the same tag first, then the same language in another form. */
function matching(wanted: string, available: readonly LocaleCode[]): LocaleCode | undefined {
  const tag = wanted.toLowerCase();
  return (
    available.find((code) => code.toLowerCase() === tag) ??
    available.find((code) => primary(code) === primary(tag))
  );
}

/**
 * The language the Narration of a Story is played in (`PRF-7`).
 *
 * - The language of Stories the person chose in the Profile, when the Story
 *   exists in it.
 * - Otherwise — the person chose none, or the Story does not exist in it —
 *   the language of the interface.
 * - Otherwise the first language the Story exists in: a Story told in
 *   another language is better than a Place passed in silence.
 * - `null` when the Story has no Narration at all.
 *
 * It is asked again for every Story, so a change of the Profile holds from
 * the next Story played; the Story being told is not interrupted.
 */
export function narrationLanguage(choice: {
  readonly profile: Pick<Profile, 'storyLanguage'>;
  /** The code of the language the interface is shown in now. */
  readonly interfaceLanguage: string;
  /** The languages the Story has a Narration in, in the order of the data of the city. */
  readonly available: readonly LocaleCode[];
}): LocaleCode | null {
  const { profile, interfaceLanguage, available } = choice;
  const chosen =
    profile.storyLanguage === null ? undefined : matching(profile.storyLanguage, available);
  return chosen ?? matching(interfaceLanguage, available) ?? available[0] ?? null;
}

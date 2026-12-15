import { themeIds, type PartyMemberView, type PartyOption } from '@promenade/contracts';
import type { MessageKey } from '@promenade/i18n';

import type { Translator } from '../i18n/LocaleProvider';

/** The most themes a member's tag names: two are a phrase, three a list. */
const TAG_THEMES = 2;
/** The most members the line names as getting what they like: the rest are in the tags. */
const LINE_MEMBERS = 2;
/** The theme of a member who would like a coffee break: their Break is "for" them. */
const FOOD_THEME = 'food';

const knownThemes: ReadonlySet<string> = new Set(themeIds);

/** A theme's name in running text: lower case after its first letter, as the glossary asks (7.2). */
function themeName(t: Translator['t'], themeId: string): string | null {
  if (!knownThemes.has(themeId)) return null;
  const name = t(`theme.${themeId}` as MessageKey);
  return name.charAt(0).toLocaleLowerCase() + name.slice(1);
}

function capitalised(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/** What an option says of itself to the Party (`PTY-8`): its one line, and a tag per member. */
export interface OptionWords {
  readonly line: string;
  readonly tags: readonly { readonly member: string; readonly got: string }[];
}

/**
 * The line and the tags of a Party option (`PTY-8`), told from what the
 * option gives each member (`partyShares` of `contracts`) and nothing else,
 * in the language of the reader; never by a model.
 *
 * - A tag says what was taken into account for one member: the themes they
 *   like that Places of the option are for, the coffee break for one who
 *   likes food, a liked theme the option has none of, and each of their
 *   Dealbreakers the option keeps — "no bars". A member who gave nothing to
 *   take into account gets "anything goes".
 * - The line names the members the option gives most of what they like,
 *   and — honestly — whoever gets least (§4.8, edge cases). It never says
 *   the option suits everyone (§4.8, rules); where nobody gets anything they
 *   like, it says that no Dealbreaker is broken, and little else.
 */
export function optionWords(
  t: Translator['t'],
  option: PartyOption,
  members: readonly PartyMemberView[],
  hasBreak: boolean,
): OptionWords {
  const nameOf = (memberId: string) =>
    members.find((member) => member.memberId === memberId)?.name ?? '';

  const gains = option.shares.map((share) => {
    const themes = share.themes.slice(0, TAG_THEMES).flatMap((theme) => {
      const name = themeName(t, theme.themeId);
      return name === null ? [] : [t('party.share.theme', { theme: name, count: theme.stops })];
    });
    const likesFood =
      share.themes.some((theme) => theme.themeId === FOOD_THEME) ||
      share.missing.includes(FOOD_THEME);
    const coffee = hasBreak && likesFood ? [t('party.share.break')] : [];
    return {
      share,
      phrases: [...themes, ...coffee],
      stops: share.themes.reduce((sum, one) => sum + one.stops, 0),
    };
  });

  const tags = gains.map(({ share, phrases }) => {
    const missing = share.missing
      .filter((themeId) => !(themeId === FOOD_THEME && hasBreak))
      .slice(0, 1)
      .flatMap((themeId) => {
        const name = themeName(t, themeId);
        return name === null ? [] : [t('party.share.missing', { theme: name })];
      });
    const keeps = share.dealbreakers.map((dealbreaker) => t(`party.keeps.${dealbreaker}`));
    const got = [...phrases, ...missing, ...keeps];
    return {
      member: nameOf(share.memberId),
      got: got.length === 0 ? t('party.share.neutral') : got.join('; '),
    };
  });

  const named = gains
    .filter((gain) => gain.phrases.length > 0 && !gain.share.least)
    .sort((a, b) => b.stops - a.stops)
    .slice(0, LINE_MEMBERS)
    .map((gain) =>
      t('party.line.for', { name: nameOf(gain.share.memberId), what: gain.phrases.join(', ') }),
    );
  const least = option.shares.filter((share) => share.least).map((share) => nameOf(share.memberId));
  const parts = [
    ...(named.length === 0 ? [] : [named.join(', ')]),
    ...(least.length === 0
      ? []
      : [
          t(least.length > 1 ? 'party.line.least.many' : 'party.line.least', {
            names: least.join(', '),
          }),
        ]),
  ];
  return {
    line: parts.length === 0 ? t('party.line.nothing') : capitalised(parts.join('; ')),
    tags,
  };
}

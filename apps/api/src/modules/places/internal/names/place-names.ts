import type { PlaceNameOrigin } from '@promenade/contracts';

import type { NameValue } from '../changes/attributes.ts';
import { transliterate, type TransliterationScheme } from './transliteration.ts';

/**
 * Names per language (`I18N-2`; ADR-0030, points 4 and 19): every Place has
 * a name in each output language, taken from its Sources by a fixed rank,
 * or else transliterated and marked as such, until Preparation proposes one
 * or a Curator sets one.
 */

/** A name a Source gives a Place in a language. */
export interface SourceName {
  readonly sourceId: string;
  readonly recordId: string;
  readonly locale: string;
  readonly name: string;
  /** The name as it is written where the Place stands: the map's own name. */
  readonly local: boolean;
}

/** How the names of a country are chosen, as data. */
export interface NameSettings {
  /** The output languages, the local one first. */
  readonly languages: readonly string[];
  /** The Sources whose names are taken, the first first; a Source not named here gives none. */
  readonly rank: readonly string[];
  /** The schemes names are romanised by, by the language a name is written in. */
  readonly transliteration: readonly TransliterationScheme[];
}

/** The name chosen in a language, with where it comes from. */
export interface ChosenName {
  readonly value: NameValue;
  /** The Source and record it is taken from; for a transliteration, the language it is made from. */
  readonly from:
    | { readonly kind: 'source'; readonly sourceId: string; readonly recordId: string }
    | { readonly kind: 'transliteration'; readonly locale: string };
}

/**
 * The names of a Place in every output language, from the names its Sources
 * give it.
 *
 * - **By rank.** In each language the name of the first Source of the rank
 *   that has one; between two records of one Source, the one in the order of
 *   their identifiers.
 * - **The local name** is the one a Source marks as written where the Place
 *   stands, of the highest Source that marks one; when none does, the name
 *   in the first language is the local one.
 * - **Transliterated** where no Source has a name: from the local name when
 *   a scheme romanises its language into the language asked, else from the
 *   first name, in the order of the languages, that one does; a language no
 *   scheme reaches gets the local name as it is written, marked the same way.
 *
 * A Place no Source names in any language gets no name: by the glossary it is
 * no Place. Deterministic: the order of the names given does not matter.
 */
export function chooseNames(
  given: readonly SourceName[],
  settings: NameSettings,
): ReadonlyMap<string, ChosenName> {
  const rankOf = (sourceId: string): number => {
    const index = settings.rank.indexOf(sourceId);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const ordered = given
    .filter(
      (one) => settings.rank.includes(one.sourceId) && settings.languages.includes(one.locale),
    )
    .sort(
      (a, b) =>
        rankOf(a.sourceId) - rankOf(b.sourceId) ||
        (a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0) ||
        (a.locale < b.locale ? -1 : a.locale > b.locale ? 1 : 0),
    );

  const fromSources = new Map<string, SourceName>();
  for (const one of ordered) if (!fromSources.has(one.locale)) fromSources.set(one.locale, one);
  if (fromSources.size === 0) return new Map();

  const localLocale =
    ordered.find((one) => one.local && fromSources.get(one.locale) === one)?.locale ??
    settings.languages.find((locale) => fromSources.has(locale)) ??
    '';

  const chosen = new Map<string, ChosenName>();
  for (const locale of settings.languages) {
    const one = fromSources.get(locale);
    if (one === undefined) continue;
    chosen.set(locale, {
      value: { name: one.name, origin: 'source', local: locale === localLocale },
      from: { kind: 'source', sourceId: one.sourceId, recordId: one.recordId },
    });
  }

  for (const locale of settings.languages) {
    if (chosen.has(locale)) continue;
    const made = transliterated(locale, localLocale, fromSources, settings);
    chosen.set(locale, made);
  }
  return chosen;
}

function transliterated(
  locale: string,
  localLocale: string,
  fromSources: ReadonlyMap<string, SourceName>,
  settings: NameSettings,
): ChosenName {
  const schemeFrom = (from: string) =>
    settings.transliteration.find((scheme) => scheme.from === from && scheme.into.includes(locale));
  const candidates = [localLocale, ...settings.languages.filter((one) => one !== localLocale)];
  for (const from of candidates) {
    const source = fromSources.get(from);
    const scheme = schemeFrom(from);
    if (source === undefined || scheme === undefined) continue;
    return {
      value: { name: transliterate(source.name, scheme), origin: 'transliterated', local: false },
      from: { kind: 'transliteration', locale: from },
    };
  }
  const local = fromSources.get(localLocale);
  return {
    value: { name: local?.name ?? '', origin: 'transliterated', local: false },
    from: { kind: 'transliteration', locale: localLocale },
  };
}

/** The ranks of the marks of a name: whose name stands over whose (ADR-0030, points 3, 19). */
const MARK_RANK: Readonly<Record<PlaceNameOrigin, number>> = {
  transliterated: 1,
  generated: 2,
  source: 3,
  curator: 4,
};

/**
 * What a name chosen from the Sources does to the name a Place holds:
 *
 * - a Curator's name is never replaced: a Source's other name is proposed to
 *   the Curator, and a transliteration is not offered at all;
 * - a name generated by Preparation is replaced by a Source's, and not by a
 *   transliteration; it replaces a transliteration itself;
 * - a transliteration is replaced by a Source's name, and by a transliteration
 *   made again when the name it is made from changed;
 * - a Source's name stands until a Source's other name replaces it: between
 *   the Sources the rank decides, so the name chosen is applied;
 * - a name no record set — loaded from a seed — that differs from the Sources'
 *   is a disagreement: the Curator's in an area opened to one, and left as it
 *   is elsewhere; a transliteration loaded so stays.
 */
export function decideName(
  current: { readonly value: NameValue | null; readonly attributed: boolean },
  chosen: NameValue,
  openedArea: boolean,
): 'apply' | 'propose' | 'keep' {
  const held = current.value;
  if (held === null) return 'apply';
  if (held.origin === 'curator') return chosen.origin === 'source' ? 'propose' : 'keep';
  if (MARK_RANK[chosen.origin] > MARK_RANK[held.origin]) return 'apply';
  if (MARK_RANK[chosen.origin] < MARK_RANK[held.origin]) return 'keep';
  if (current.attributed) return 'apply';
  return chosen.origin === 'source' && openedArea ? 'propose' : 'keep';
}

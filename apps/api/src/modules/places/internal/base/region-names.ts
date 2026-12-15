import type { LocalizedName } from '@promenade/contracts';

import { transliterate, type TransliterationScheme } from '../names/transliteration.ts';

/**
 * The names of a region in every output language of its country (S1.3-08),
 * as the names of a Place are made (ADR-0030, point 19): those its data
 * gives — read from the boundary relation of the map when the gathering file
 * of the country is written —, and for a language it gives none in, the
 * local name romanised by the country's official scheme, tried from the
 * local language first and then from each other language it is named in; a
 * language no scheme reaches gets the local name as it is written. A region
 * named in no language stays unnamed: nothing is made up.
 */
export function regionNamesIn(
  names: readonly LocalizedName[],
  languages: readonly string[],
  schemes: readonly TransliterationScheme[],
): readonly LocalizedName[] {
  if (names.length === 0) return [];
  const [localLocale] = languages;
  const given = new Map(names.map((name) => [name.locale, name.name]));
  const local =
    (localLocale === undefined ? undefined : given.get(localLocale)) ?? names[0]?.name ?? '';
  const made: LocalizedName[] = [...names];
  for (const locale of languages) {
    if (given.has(locale)) continue;
    const from = [
      ...(localLocale === undefined ? [] : [localLocale]),
      ...names.map((name) => name.locale).filter((one) => one !== localLocale),
    ];
    let name = local;
    for (const language of from) {
      const written = given.get(language);
      const scheme = schemes.find((one) => one.from === language && one.into.includes(locale));
      if (written === undefined || scheme === undefined) continue;
      name = transliterate(written, scheme);
      break;
    }
    made.push({ locale, name });
  }
  return made;
}

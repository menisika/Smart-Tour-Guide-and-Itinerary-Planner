import type { Locale } from '@promenade/i18n';

import { SourceLine } from '../components/facts.tsx';
import sample from './sample.generated.json';
import { WORDS, type ConsoleWords } from './words.ts';

/**
 * What the specimens show: the reference Outing, the cited passage that
 * stands in for a Story, and the console's own data — all of it from
 * `sample.generated.json`, none of it written here.
 */
export const data = sample;

export type Stop = (typeof sample.stops)[number];

/** The item of a list that has to be there: a specimen is drawn on known data. */
export function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item ${String(index)} of ${String(items.length)}`);
  return item;
}

/** The words of the console in a language. */
export const wordsOf = (lang: Locale): ConsoleWords => WORDS[lang];

/** A date as the console writes it in a cell. */
export function day(iso: string, lang: Locale): string {
  const [y = '', m = '', d = ''] = iso.split('-');
  return lang === 'ru' ? `${d}.${m}.${y}` : `${y}-${m}-${d}`;
}

/** The name of a kind of Place; a kind without a name of its own is a building. */
export const kindName = (c: ConsoleWords, kind: string): string =>
  c.kinds[kind] ?? c.kinds['building'] ?? kind;

/** The date of the extract of the map the console's data was taken from. */
export const extract = data.console.changes.source.extract;

/** The cited passage that stands in for a Story, in a language. */
export const passageOf = (lang: Locale) => data.outingNow.story[lang];

/** The source of the cited passage, as one line. */
export function Cite({ lang }: { readonly lang: Locale }) {
  const c = wordsOf(lang);
  const from = passageOf(lang).source;
  return (
    <SourceLine
      work={from.work}
      article={lang === 'ru' ? `«${from.article}»` : `“${from.article}”`}
      revision={`${c.number(from.revision)} · ${day(from.revision_date, lang)}`}
      licence={from.licence}
      name={c.openSource}
    />
  );
}

import type { Boundary, GeoPoint } from '@promenade/contracts';
import { distanceMeters } from '@promenade/geo';

import { containsPoint } from '../sources/area.ts';

/**
 * How alike a record of a Source and a Place are (ADR-0030, point 7): by
 * name and by position, as whole numbers per mille, so that a score is the
 * same on every machine and a threshold is a plain number.
 */

/** Latin letters that look like Cyrillic ones, read as those in a word that mixes the two scripts. */
const LOOK_ALIKES: Readonly<Record<string, string>> = {
  a: 'а',
  c: 'с',
  e: 'е',
  i: 'і',
  k: 'к',
  m: 'м',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
};
const CYRILLIC = /[Ѐ-ӿ]/;
const LATIN = /[a-z]/;

/**
 * A name as it is compared: lower case, `ё` as `е`, punctuation and quotes as
 * spaces, one space between words; and a word that mixes Cyrillic and Latin
 * letters — a Latin `o` typed into a Cyrillic word — read in Cyrillic.
 */
export function comparableName(name: string): string {
  return name
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) =>
      CYRILLIC.test(word) && LATIN.test(word)
        ? Array.from(word, (letter) => LOOK_ALIKES[letter] ?? letter).join('')
        : word,
    )
    .join(' ');
}

function bigrams(text: string): Map<string, number> {
  const counted = new Map<string, number>();
  const letters = Array.from(text);
  for (let index = 0; index + 1 < letters.length; index += 1) {
    const pair = `${letters[index] ?? ''}${letters[index + 1] ?? ''}`;
    counted.set(pair, (counted.get(pair) ?? 0) + 1);
  }
  return counted;
}

/** The share of letter pairs two texts have in common (Dice's coefficient), per mille. */
function pairsInCommon(a: string, b: string): number {
  const first = bigrams(a);
  const second = bigrams(b);
  let common = 0;
  let total = 0;
  for (const [pair, count] of first) {
    common += Math.min(count, second.get(pair) ?? 0);
    total += count;
  }
  for (const count of second.values()) total += count;
  return total === 0 ? 0 : Math.floor((2000 * common) / total);
}

/** Every word of the shorter name is a word of the longer, of two words or more: as good as the same name. */
const WORDS_CONTAINED = 900;

/**
 * How alike two names are, per mille: 1000 for the same name as compared;
 * {@link WORDS_CONTAINED} when every word of the shorter — of two words or
 * more — is in the longer ("Hostel Urban" and "Urban Hostel", a name and the
 * same name with a year after it); otherwise the share of letter pairs in
 * common. A one-word name is never taken as contained in a longer one: a
 * café called "Palace" near a palace is the error this guards against.
 */
export function nameSimilarity(a: string, b: string): number {
  const first = comparableName(a);
  const second = comparableName(b);
  if (first === '' || second === '') return 0;
  if (first === second) return 1000;
  const [shorter, longer] =
    first.split(' ').length <= second.split(' ').length
      ? [first.split(' '), new Set(second.split(' '))]
      : [second.split(' '), new Set(first.split(' '))];
  const pairs = pairsInCommon(first, second);
  if (shorter.length >= 2 && shorter.every((word) => longer.has(word))) {
    return Math.max(WORDS_CONTAINED, pairs);
  }
  return pairs;
}

/** The best similarity of any name of one with any name of the other, per mille. */
export function bestNameSimilarity(a: readonly string[], b: readonly string[]): number {
  let best = 0;
  for (const one of a) for (const other of b) best = Math.max(best, nameSimilarity(one, other));
  return best;
}

/**
 * How far a point is from a Place, in whole metres: 0 inside the ground of a
 * Territory, otherwise from the point that stands for it.
 */
export function metresFrom(
  point: GeoPoint,
  place: { readonly location: GeoPoint; readonly boundary: Boundary | null },
): number {
  if (place.boundary !== null && containsPoint(place.boundary, point)) return 0;
  return Math.round(distanceMeters(point, place.location));
}

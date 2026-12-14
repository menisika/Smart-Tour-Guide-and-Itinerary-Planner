import { z } from 'zod';

/**
 * A transliteration scheme as data (ADR-0030, point 19; the owner's answer of
 * 13 December 2026): which scheme a country's names are romanised by is a
 * setting of the country, never code. A scheme is rules tried in order at
 * every position of a name — the longest first, as the scheme's table writes
 * them — each turning a sequence of letters into Latin ones, some only after
 * a consonant (`е` is `ie` after a consonant and `je` elsewhere in the
 * national system of the first country). Anything no rule names is kept as it is:
 * digits, Latin letters, punctuation.
 *
 * Letters are matched in lower case; a rule that meets an upper-case letter
 * writes its first Latin letter in upper case (`Х` → `Ch`, `Ж` → `Ž`).
 */
export const transliterationSchemeSchema = z.strictObject({
  about: z.string().optional(),
  /** Where the scheme is published, for whoever checks the table. */
  source: z.strictObject({ title: z.string().min(1), address: z.url() }).optional(),
  /** The language the names are written in, as a language code: `be`. */
  from: z.string().min(2).max(16),
  /** The languages a name romanised by it is shown in: those written in Latin letters. */
  into: z.array(z.string().min(2).max(16)).min(1),
  /** The letters after which an `after-consonant` rule applies, in lower case. */
  consonants: z.string().min(1),
  rules: z
    .array(
      z.union([
        z.tuple([z.string().min(1), z.string()]),
        z.tuple([z.string().min(1), z.string(), z.literal('after-consonant')]),
      ]),
    )
    .min(1),
});
export type TransliterationScheme = z.infer<typeof transliterationSchemeSchema>;

function capitalised(latin: string): string {
  const [first, ...rest] = Array.from(latin);
  return first === undefined ? latin : `${first.toUpperCase()}${rest.join('')}`;
}

/**
 * The name romanised by the scheme. Deterministic: the same name and scheme
 * give the same text, on any machine.
 */
export function transliterate(name: string, scheme: TransliterationScheme): string {
  const letters = Array.from(name);
  const lower = letters.map((letter) => letter.toLowerCase());
  const consonants = new Set(Array.from(scheme.consonants));
  let written = '';
  let position = 0;
  while (position < letters.length) {
    let matched = false;
    for (const rule of scheme.rules) {
      const [match, latin, condition] = rule;
      const sequence = Array.from(match);
      if (!sequence.every((letter, offset) => lower[position + offset] === letter)) continue;
      if (condition === 'after-consonant' && !consonants.has(lower[position - 1] ?? '')) continue;
      const upper = letters[position] !== lower[position];
      written += upper ? capitalised(latin) : latin;
      position += sequence.length;
      matched = true;
      break;
    }
    if (!matched) {
      written += letters[position] ?? '';
      position += 1;
    }
  }
  return written;
}

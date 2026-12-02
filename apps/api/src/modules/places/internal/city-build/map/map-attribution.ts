/**
 * Who the data of a map is by (`NFR-19`; ADR-0008, point 6): read from the
 * archive itself, where its builder states it, so that the credit travels
 * with the tiles and is never a sentence somebody remembered to write.
 */

/**
 * What is shown when an archive states nobody: the tiles are OpenStreetMap
 * data by decision (ADR-0008, point 1), and a map is never shown uncredited.
 */
export const OPENSTREETMAP_ATTRIBUTION = '© OpenStreetMap';

/** The longest credit the manifest of a city version holds (`cityMapSchema`). */
const LONGEST_ATTRIBUTION = 512;

const NAMED_CHARACTERS: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
};

/**
 * A credit as plain text. A published build states it as a fragment of a web
 * page — a link around "© OpenStreetMap" — and it is shown on a phone and in
 * a list as well as on a web map, so the tags go and the characters they
 * spelled out come back.
 */
function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole: string, name: string) => {
      if (name.startsWith('#')) {
        const code =
          name[1] === 'x' || name[1] === 'X'
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return NAMED_CHARACTERS[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** The credit of an archive, from its metadata; the credit to OpenStreetMap when it states none. */
export function attributionOf(metadata: Readonly<Record<string, unknown>>): string {
  const stated = metadata['attribution'];
  const text = typeof stated === 'string' ? plainText(stated) : '';
  if (text === '') return OPENSTREETMAP_ATTRIBUTION;

  if (text.length > LONGEST_ATTRIBUTION) {
    throw new RangeError(
      `The map archive credits its data in ${text.length} characters, and a credit of at most ${LONGEST_ATTRIBUTION} can be shown.`,
    );
  }
  return text;
}

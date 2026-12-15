/**
 * What Wikimedia Commons says of a file (ADR-0011, point 4): its thumbnail
 * at a width, its file page, and the metadata of its description page — who
 * made it and under which licence — as the Action API gives them
 * (`prop=imageinfo`, `iiprop=url|extmetadata|mime`, `iiurlwidth`).
 *
 * Pure: the reader of photographs (`place-photos.ts`) asks, this reads.
 */
import { z } from 'zod';

export const COMMONS_HOST = 'commons.wikimedia.org';

/** The Source the photographs of Commons are read from, with its stated limit (`STATED_SOURCE_LIMITS`). */
export const COMMONS_SOURCE = 'wikimedia-commons';

/** The fields of the description page a photograph needs, and no others. */
export const COMMONS_METADATA_FIELDS = [
  'Artist',
  'Credit',
  'LicenseShortName',
  'LicenseUrl',
  'License',
  'UsageTerms',
  'Copyrighted',
].join('|');

const metadataFieldSchema = z.looseObject({ value: z.unknown() });

const imageInfoSchema = z.looseObject({
  thumburl: z.string().optional(),
  thumbwidth: z.number().optional(),
  url: z.string().optional(),
  width: z.number().optional(),
  descriptionurl: z.string().optional(),
  mime: z.string().optional(),
  extmetadata: z.record(z.string(), metadataFieldSchema).optional(),
});

const pageSchema = z.looseObject({
  title: z.string(),
  missing: z.unknown().optional(),
  invalid: z.unknown().optional(),
  imageinfo: z.array(imageInfoSchema).optional(),
});

/** An answer of `action=query&prop=imageinfo` in `formatversion=2`. */
export const imageInfoAnswerSchema = z.looseObject({
  query: z
    .looseObject({
      normalized: z.array(z.looseObject({ from: z.string(), to: z.string() })).optional(),
      pages: z.array(pageSchema).optional(),
    })
    .optional(),
});
export type ImageInfoAnswer = z.infer<typeof imageInfoAnswerSchema>;

/** A file of Commons as one answer gives it, at the width it was asked for. */
export interface CommonsFile {
  /** The title as the item names it: `File:` and its name. */
  readonly title: string;
  /** The thumbnail at the width asked for — the file itself when it is narrower. */
  readonly thumbnail: { readonly url: string; readonly width: number };
  /** The file page on Commons. */
  readonly page: string;
  readonly mime: string | null;
  /** The fields of its description page, as text. */
  readonly metadata: Readonly<Record<string, string>>;
}

/** The title Commons gives the file an item names: `File:` and the name with spaces. */
export function fileTitleOf(name: string): string {
  const bare = name
    .replace(/^(File|Image):/i, '')
    .replace(/_/g, ' ')
    .trim();
  return `File:${bare.charAt(0).toUpperCase()}${bare.slice(1)}`;
}

function absolute(url: string): string {
  return url.startsWith('//') ? `https:${url}` : url;
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

/**
 * The files of one answer, by the title they were asked by: Commons
 * normalises a title it is given (`File:a_b.jpg` → `File:A b.jpg`) and
 * answers by the normal one, which is mapped back. A file it does not have,
 * or gives no thumbnail of, is left out.
 */
export function filesOfAnswer(
  answer: ImageInfoAnswer,
  asked: readonly string[],
): ReadonlyMap<string, CommonsFile> {
  const normal = new Map<string, string>();
  for (const { from, to } of answer.query?.normalized ?? []) normal.set(from, to);
  const byTitle = new Map<string, z.infer<typeof pageSchema>>();
  for (const page of answer.query?.pages ?? []) byTitle.set(page.title, page);

  const files = new Map<string, CommonsFile>();
  for (const title of asked) {
    const page = byTitle.get(normal.get(title) ?? title);
    if (page === undefined || page.missing !== undefined || page.invalid !== undefined) continue;
    const info = page.imageinfo?.[0];
    const url = info?.thumburl ?? info?.url;
    const width = info?.thumbwidth ?? info?.width;
    if (info === undefined || url === undefined || width === undefined) continue;
    const metadata: Record<string, string> = {};
    for (const [name, field] of Object.entries(info.extmetadata ?? {})) {
      const text = textOf(field.value);
      if (text !== null) metadata[name] = text;
    }
    files.set(title, {
      title,
      thumbnail: { url: absolute(url), width: Math.round(width) },
      page: absolute(
        info.descriptionurl ??
          `https://${COMMONS_HOST}/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
      ),
      mime: info.mime ?? null,
      metadata,
    });
  }
  return files;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Text written in HTML — the `Artist` of a description page, a link to a
 * user's page with words around it — as plain text: the tags gone, the
 * entities read, the white space of the source made one space. `null` when
 * nothing is left.
 */
export function plainText(html: string, longest = 256): string | null {
  const text = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
      if (name.startsWith('#x') || name.startsWith('#X')) {
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      }
      if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '') return null;
  return text.length <= longest ? text : `${text.slice(0, longest - 1).trimEnd()}…`;
}

/** A licence that allows reuse, by its family. */
export type ReusableLicence = 'public-domain' | 'cc0' | 'cc-by' | 'cc-by-sa';

/**
 * The family of a licence that allows reuse with attribution at most —
 * public domain, CC0, CC BY and CC BY-SA, in any version — or `null` for any
 * other: a licence that forbids commercial use or derivatives, the GFDL
 * alone, a file of fair use, a licence not stated. Read from the machine
 * name Commons gives (`License`: `cc-by-sa-4.0`, `pd`, `cc0`), else from the
 * short name (`CC BY-SA 4.0`, `Public domain`).
 */
export function reusableLicence(
  metadata: Readonly<Record<string, string>>,
): ReusableLicence | null {
  const machine = (metadata['License'] ?? '').trim().toLowerCase();
  const short = (metadata['LicenseShortName'] ?? '').trim().toLowerCase();
  for (const name of [machine, short.replace(/\s+/g, '-')]) {
    if (name === '') continue;
    if (/(^|-)(nc|nd)(-|$)/.test(name)) return null;
    if (name === 'pd' || name.startsWith('pd-') || name.startsWith('public-domain')) {
      return 'public-domain';
    }
    if (name === 'cc0' || name.startsWith('cc0-') || name.startsWith('cc-zero')) return 'cc0';
    if (/^cc-by-sa(-\d|$)/.test(name)) return 'cc-by-sa';
    if (/^cc-by(-\d|$)/.test(name)) return 'cc-by';
  }
  return null;
}

/** Who made a file, as plain text: its `Artist`, else its `Credit`; `null` when neither says. */
export function authorOf(metadata: Readonly<Record<string, string>>): string | null {
  for (const field of ['Artist', 'Credit']) {
    const value = metadata[field];
    if (value === undefined) continue;
    const text = plainText(value);
    if (text !== null) return withoutEcho(text);
  }
  return null;
}

/**
 * A name a template wrote twice, once per language it carries ("Unknown
 * authorUnknown author"), said once.
 */
function withoutEcho(text: string): string {
  for (const gap of [0, 1]) {
    const half = (text.length - gap) / 2;
    if (!Number.isInteger(half) || half === 0) continue;
    const first = text.slice(0, half);
    if (first === text.slice(half + gap) && (gap === 0 || text[half] === ' ')) return first;
  }
  return text;
}

/** The short name a licence is shown by: the one Commons gives, else the family's. */
export function licenceNameOf(
  metadata: Readonly<Record<string, string>>,
  family: ReusableLicence,
): string {
  const short = plainText(metadata['LicenseShortName'] ?? '', 128);
  if (short !== null) return short;
  switch (family) {
    case 'public-domain':
      return 'Public domain';
    case 'cc0':
      return 'CC0';
    case 'cc-by':
      return 'CC BY';
    case 'cc-by-sa':
      return 'CC BY-SA';
  }
}

/** The address of a licence's text, when the description page gives one that is an address. */
export function licenceUrlOf(metadata: Readonly<Record<string, string>>): string | null {
  const url = plainText(metadata['LicenseUrl'] ?? '', 1024);
  if (url === null) return null;
  const full = absolute(url);
  try {
    const parsed = new URL(full);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

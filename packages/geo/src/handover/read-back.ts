/**
 * A handed-over file read back (`EDT-9`, acceptance: "an exported file read
 * back gives the stops of the Route in its order"): just enough of GPX and
 * KML to read what `files.ts` writes, for the tests of the files and of the
 * screens that save them. It is no general reader of either format.
 */

export interface ReadPoint {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
}

export interface ReadFile {
  readonly name: string;
  readonly pageAddress: string | null;
  readonly credit: string | null;
  /** The stops as points, in order. */
  readonly points: readonly ReadPoint[];
  /** The stops as one route, in order. */
  readonly route: readonly (readonly [number, number])[];
  /** The walking line: `[longitude, latitude]` positions, in order. */
  readonly track: readonly (readonly [number, number])[];
}

const unescape = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** The first group `pattern` finds in `text`, as text. */
const first = (text: string, pattern: RegExp): string | null => {
  const found = pattern.exec(text);
  return found?.[1] === undefined ? null : unescape(found[1]);
};

/** The markup `pattern` finds in `text`, left as markup. */
const part = (text: string, pattern: RegExp): string => pattern.exec(text)?.[1] ?? '';

/** A GPX file as `gpxOf` writes it. */
export function readGpx(text: string): ReadFile {
  const pointsOf = (tag: string) =>
    [
      ...text.matchAll(
        new RegExp(`<${tag} lat="([^"]+)" lon="([^"]+)">\\s*<name>([^<]*)</name>`, 'g'),
      ),
    ].map((match) => ({
      latitude: Number(match[1]),
      longitude: Number(match[2]),
      name: unescape(match[3] ?? ''),
    }));
  const metadata = part(text, /<metadata>([\s\S]*?)<\/metadata>/);
  return {
    name: first(metadata, /<name>([^<]*)<\/name>/) ?? '',
    pageAddress: first(metadata, /<link href="([^"]*)"/),
    credit: first(metadata, /<copyright author="([^"]*)"/),
    points: pointsOf('wpt'),
    route: pointsOf('rtept').map((point) => [point.longitude, point.latitude] as const),
    track: [...text.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map(
      (match) => [Number(match[2]), Number(match[1])] as const,
    ),
  };
}

const positionsOf = (coordinates: string) =>
  coordinates
    .trim()
    .split(/\s+/)
    .filter((item) => item !== '')
    .map((item) => {
      const [longitude, latitude] = item.split(',').map(Number);
      return [longitude ?? Number.NaN, latitude ?? Number.NaN] as const;
    });

/** A KML file as `kmlOf` writes it. */
export function readKml(text: string): ReadFile {
  const document = part(text, /<Document>([\s\S]*)<\/Document>/);
  const points = [
    ...document.matchAll(
      /<Placemark><name>([^<]*)<\/name><Point><coordinates>([^<]*)<\/coordinates><\/Point><\/Placemark>/g,
    ),
  ].map((match) => {
    const [longitude, latitude] = positionsOf(match[2] ?? '')[0] ?? [Number.NaN, Number.NaN];
    return { name: unescape(match[1] ?? ''), latitude, longitude };
  });
  const route =
    first(document, /<LineString><coordinates>([^<]*)<\/coordinates><\/LineString>/) ?? '';
  const track =
    first(
      document,
      /<LineString><tessellate>1<\/tessellate><coordinates>([^<]*)<\/coordinates><\/LineString>/,
    ) ?? '';
  return {
    name: first(document, /^\s*<name>([^<]*)<\/name>/) ?? '',
    pageAddress: first(document, /<atom:link href="([^"]*)"/),
    credit: first(document, /<atom:author><atom:name>([^<]*)<\/atom:name>/),
    points,
    route: positionsOf(route),
    track: positionsOf(track),
  };
}

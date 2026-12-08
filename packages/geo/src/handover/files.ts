import { degreesText, type HandoverRoute, type LinePosition } from './route.ts';

/**
 * A Route as a file for another map application (ADR-0032, point 5): GPX 1.1
 * and KML with the same content — the stops as points and as one route, the
 * walking line as a track — each with the name of the Route, the address of
 * its Route Page and the attribution to OpenStreetMap (`NFR-19`). Nothing
 * about the person and no Story text.
 */

/** Whose data the coordinates are, as OpenStreetMap asks to be credited. */
export const OPENSTREETMAP_CREDIT = '© OpenStreetMap contributors';
/** The licence of OpenStreetMap's data. */
export const ODBL_ADDRESS = 'https://opendatacommons.org/licenses/odbl/';

/** A file of a Route: what it is called, what it holds, and its media type. */
export interface HandoverFile {
  readonly fileName: string;
  readonly mediaType: string;
  readonly text: string;
}

/** The file formats, in the order "Save as a file" lists them. */
export const fileFormats = ['gpx', 'kml'] as const;
export type FileFormat = (typeof fileFormats)[number];

const MEDIA_TYPES: Readonly<Record<FileFormat, string>> = {
  gpx: 'application/gpx+xml',
  kml: 'application/vnd.google-earth.kml+xml',
};

/** Text made safe inside an XML element or attribute. */
function xml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .split('')
    .filter((character) => !isControl(character) || '\t\n\r'.includes(character))
    .join('');
}

/** A character of the C0 controls, which XML 1.0 refuses but for tab, line feed and carriage return. */
function isControl(character: string): boolean {
  return character.charCodeAt(0) < 0x20;
}

/** The walking line of every leg as one track: a leg begins where the one before ended. */
function trackOf(route: HandoverRoute): LinePosition[] {
  const track: LinePosition[] = [];
  for (const leg of route.line) {
    for (const position of leg) {
      const last = track[track.length - 1];
      if (last?.[0] === position[0] && last[1] === position[1]) continue;
      track.push(position);
    }
  }
  return track;
}

/** A name a file can be saved under: the Route's name without what a file system refuses. */
export function fileNameOf(route: Pick<HandoverRoute, 'name'>, format: FileFormat): string {
  const base = route.name
    .split('')
    .map((character) => (isControl(character) ? ' ' : character))
    .join('')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base === '' ? 'route' : base}.${format}`;
}

/** The GPX 1.1 file of a Route (https://www.topografix.com/GPX/1/1/). */
export function gpxOf(route: HandoverRoute): HandoverFile {
  const point = (tag: string, at: { latitude: number; longitude: number }, name: string) =>
    `<${tag} lat="${degreesText(at.latitude)}" lon="${degreesText(at.longitude)}"><name>${xml(name)}</name></${tag}>`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Promenade" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${xml(route.name)}</name>`,
    `    <copyright author="${xml(OPENSTREETMAP_CREDIT)}"><license>${ODBL_ADDRESS}</license></copyright>`,
    ...(route.pageAddress === null
      ? []
      : [`    <link href="${xml(route.pageAddress)}"><text>${xml(route.name)}</text></link>`]),
    '  </metadata>',
    ...route.points.map(
      (stop, index) => `  ${point('wpt', stop, `${String(index + 1)}. ${stop.name}`)}`,
    ),
    '  <rte>',
    `    <name>${xml(route.name)}</name>`,
    ...route.points.map((stop) => `    ${point('rtept', stop, stop.name)}`),
    '  </rte>',
    ...(route.line.length === 0
      ? []
      : [
          '  <trk>',
          `    <name>${xml(route.name)}</name>`,
          '    <trkseg>',
          ...trackOf(route).map(
            ([longitude, latitude]) =>
              `      <trkpt lat="${degreesText(latitude)}" lon="${degreesText(longitude)}"/>`,
          ),
          '    </trkseg>',
          '  </trk>',
        ]),
    '</gpx>',
    '',
  ];
  return { fileName: fileNameOf(route, 'gpx'), mediaType: MEDIA_TYPES.gpx, text: lines.join('\n') };
}

/** The KML 2.2 file of a Route (https://developers.google.com/kml/documentation/kmlreference). */
export function kmlOf(route: HandoverRoute): HandoverFile {
  const coordinates = (positions: readonly LinePosition[]) =>
    positions
      .map(([longitude, latitude]) => `${degreesText(longitude)},${degreesText(latitude)}`)
      .join(' ');
  const stops: LinePosition[] = route.points.map((stop) => [stop.longitude, stop.latitude]);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <Document>',
    `    <name>${xml(route.name)}</name>`,
    `    <atom:author><atom:name>${xml(OPENSTREETMAP_CREDIT)}</atom:name></atom:author>`,
    ...(route.pageAddress === null ? [] : [`    <atom:link href="${xml(route.pageAddress)}"/>`]),
    `    <description>${xml(`${OPENSTREETMAP_CREDIT}, ODbL ${ODBL_ADDRESS}`)}</description>`,
    ...route.points.map(
      (stop, index) =>
        `    <Placemark><name>${xml(`${String(index + 1)}. ${stop.name}`)}</name><Point><coordinates>${coordinates([[stop.longitude, stop.latitude]])}</coordinates></Point></Placemark>`,
    ),
    ...(stops.length < 2
      ? []
      : [
          `    <Placemark><name>${xml(route.name)}</name><LineString><coordinates>${coordinates(stops)}</coordinates></LineString></Placemark>`,
        ]),
    ...(route.line.length === 0
      ? []
      : [
          `    <Placemark><name>${xml(route.name)}</name><LineString><tessellate>1</tessellate><coordinates>${coordinates(trackOf(route))}</coordinates></LineString></Placemark>`,
        ]),
    '  </Document>',
    '</kml>',
    '',
  ];
  return { fileName: fileNameOf(route, 'kml'), mediaType: MEDIA_TYPES.kml, text: lines.join('\n') };
}

/** The file of a Route in `format`. */
export function fileOf(route: HandoverRoute, format: FileFormat): HandoverFile {
  return format === 'gpx' ? gpxOf(route) : kmlOf(route);
}

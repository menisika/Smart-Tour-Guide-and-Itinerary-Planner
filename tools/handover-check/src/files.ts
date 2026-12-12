/**
 * The GPX and the KML file of the test Route, as "Save as a file" makes them
 * (`gpxOf`, `kmlOf` of `@promenade/geo`), read back before they reach the
 * bucket: each must give the stops of the Route in order, its Route Page and
 * the attribution to OpenStreetMap.
 */
import {
  degreesText,
  gpxOf,
  type HandoverFile,
  type HandoverRoute,
  kmlOf,
  OPENSTREETMAP_CREDIT,
  readGpx,
  readKml,
  type ReadFile,
} from '@promenade/geo';

export interface CheckFile {
  readonly label: 'GPX' | 'KML';
  readonly file: HandoverFile;
  readonly read: (text: string) => ReadFile;
}

/** The two files of a Route, in the order "Save as a file" lists them. */
export function filesOf(route: HandoverRoute): readonly CheckFile[] {
  return [
    { label: 'GPX', file: gpxOf(route), read: readGpx },
    { label: 'KML', file: kmlOf(route), read: readKml },
  ];
}

const pairOf = (latitude: number, longitude: number) =>
  `${degreesText(latitude)},${degreesText(longitude)}`;

/** What is wrong with a file read back: an empty list is a check passed. */
export function fileFaults(route: HandoverRoute, file: CheckFile): string[] {
  const read = file.read(file.file.text);
  const at = `${file.label} ${file.file.fileName}`;
  const stops = route.points.map((point) => pairOf(point.latitude, point.longitude));
  const names = route.points.map((point, index) => `${String(index + 1)}. ${point.name}`);
  const faults: string[] = [];
  if (
    read.points.map((point) => pairOf(point.latitude, point.longitude)).join(' ') !==
    stops.join(' ')
  ) {
    faults.push(`${at}: its points are not the stops in order.`);
  }
  if (read.points.map((point) => point.name).join('\n') !== names.join('\n')) {
    faults.push(`${at}: its points are not named as the stops, in order.`);
  }
  if (
    read.route.map(([longitude, latitude]) => pairOf(latitude, longitude)).join(' ') !==
    stops.join(' ')
  ) {
    faults.push(`${at}: its route is not the stops in order.`);
  }
  if (read.name !== route.name) faults.push(`${at}: it is named "${read.name}".`);
  if (read.pageAddress !== route.pageAddress) {
    faults.push(`${at}: it names the Route Page ${String(read.pageAddress)}.`);
  }
  if (read.credit !== OPENSTREETMAP_CREDIT) faults.push(`${at}: it does not credit OpenStreetMap.`);
  if (route.line.length > 0 && read.track.length < 2) faults.push(`${at}: it has no walking line.`);
  return faults;
}

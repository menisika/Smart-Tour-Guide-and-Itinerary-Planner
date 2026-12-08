/**
 * Handing a Route to other map applications (`EDT-9`; ADR-0032): links to
 * Yandex Maps, Google Maps and Apple Maps and files in GPX and KML, from the
 * stops of a Route alone, with no call to any server. Shared by the
 * application, the public web and the Route Page.
 */
export {
  degreesText,
  handoverOf,
  type HandoverPoint,
  type HandoverRoute,
  type HandoverWords,
  type LinePosition,
} from './route.ts';
export {
  appleMaps,
  googleMaps,
  type HandoverPart,
  linkTargets,
  linksOf,
  type LinkTarget,
  partsOf,
  yandexMaps,
} from './targets.ts';
export {
  fileFormats,
  type FileFormat,
  fileNameOf,
  fileOf,
  gpxOf,
  type HandoverFile,
  kmlOf,
  ODBL_ADDRESS,
  OPENSTREETMAP_CREDIT,
} from './files.ts';
export { readGpx, readKml, type ReadFile, type ReadPoint } from './read-back.ts';

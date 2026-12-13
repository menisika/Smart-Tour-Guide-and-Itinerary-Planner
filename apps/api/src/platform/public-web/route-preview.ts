import { locationOfSharedStop, type SharedRoute } from '@promenade/contracts';
import { handoverOf, type LinePosition, spreadApart } from '@promenade/geo';

/**
 * The picture of a Route that a messenger shows beside the link of its Route
 * Page (`EDT-7`; ADR-0007, point 2): the walking line with its numbered stops
 * on the ground colour of the map — the owner's choice of 6 December 2026, in
 * place of the street map of `design/approved/D-04/preview-route--usual`.
 * Drawn as SVG here and rasterised by `RoutePreviewImages`.
 *
 * It holds what the page shows and nothing more: a start or a finish taken
 * from the person's position, and the leg that touches it, are not in the
 * shared Route, and so not in the picture (`RTE-19`; §4.6, rules).
 */

/** The size Open Graph asks a large picture to have. */
export const PREVIEW_WIDTH = 1200;
export const PREVIEW_HEIGHT = 630;

/** The colours of the light map, from `design/system/tokens.json`. */
const COLOURS = {
  ground: '#eef0f3', // m-ground
  line: '#089046', // line
  lineCase: '#ffffff', // line-case
  marker: '#ffffff', // marker
  onMarker: '#0b0c0f', // on-marker
} as const;

/** What the picture is drawn in, in pixels; from `tokens.json` → `map.line`, at the scale of the picture. */
const SIZE = {
  // A disc and its edge, and room around it: the stops fill the picture and stay whole.
  margin: 60,
  line: 11,
  lineCase: 19,
  disc: 27,
  discEdge: 5,
  number: 24,
  end: 22,
} as const;

/** How far a stop's disc reaches from its point, its edge with it. */
export const PREVIEW_DISC_REACH = SIZE.disc + SIZE.discEdge / 2;

/**
 * How far apart the centres of two marks are kept: two discs and a sliver of
 * the ground between their edges, so that each number is read on its own.
 */
const MARKS_APART = Math.ceil(2 * PREVIEW_DISC_REACH) + 2;

/** The family the numbers are set in: the design system's face for what is a number. */
export const PREVIEW_NUMBER_FAMILY = 'Unbounded';

/** A point of the picture: a stop with its number, or an end the person picked on the map. */
export interface PreviewMark {
  readonly kind: 'stop' | 'end';
  /** The number of the stop on the Route, as the page numbers it: every stop counted. */
  readonly order: number;
  readonly longitude: number;
  readonly latitude: number;
}

/** What the picture draws: the line of every leg the page shows, and its marks. */
export interface PreviewDrawing {
  readonly line: readonly (readonly LinePosition[])[];
  readonly marks: readonly PreviewMark[];
}

/** The line and the marks of a shared Route. */
export function drawingOf(shared: SharedRoute): PreviewDrawing {
  const { line } = handoverOf(shared, '', null, {
    start: '',
    finish: '',
    place: () => '',
  });
  const marks: PreviewMark[] = [];
  if (shared.start !== null) marks.push({ kind: 'end', order: 0, ...shared.start });
  if (shared.finish !== null) marks.push({ kind: 'end', order: 0, ...shared.finish });
  shared.stops.forEach((stop, index) => {
    const location = locationOfSharedStop(shared, stop);
    if (location !== null) marks.push({ kind: 'stop', order: index + 1, ...location });
  });
  return { line, marks };
}

/** Web Mercator, in units of the world's width: x grows east, y grows south. */
function mercator(longitude: number, latitude: number): readonly [number, number] {
  const sin = Math.sin((Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180);
  return [(longitude + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

/** The least extent a picture frames, in metres: what keeps a Route of one stop from an absurd zoom. */
export const LEAST_METRES = 250;

/** The metres one unit of `mercator` holds at a latitude, given as its `y`. */
function metresPerUnit(y: number): number {
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * y)));
  return 40_075_016.7 * Math.cos(latitude);
}

const fixed = (value: number) => String(Math.round(value * 10) / 10);

/** Where a point of the Earth lies on the picture of a drawing, in pixels. */
export type PictureProjection = (longitude: number, latitude: number) => readonly [number, number];

/** The projection that fits a drawing into the picture, its margins left clear. */
export function projectionOf(drawing: PreviewDrawing): PictureProjection {
  const { line, marks } = drawing;
  const projected = [
    ...line.flat().map(([longitude, latitude]) => mercator(longitude, latitude)),
    ...marks.map((mark) => mercator(mark.longitude, mark.latitude)),
  ];
  // Nothing to draw: the picture is the ground alone.
  if (projected.length === 0) return () => [PREVIEW_WIDTH / 2, PREVIEW_HEIGHT / 2];
  const xs = projected.map(([x]) => x);
  const ys = projected.map(([, y]) => y);
  const [west, east] = [Math.min(...xs), Math.max(...xs)];
  const [north, south] = [Math.min(...ys), Math.max(...ys)];
  // The frame fits the Route, its margins left clear; only a Route of one stop,
  // or of stops a few metres apart, is drawn no larger than one `LEAST_METRES` across.
  const least = LEAST_METRES / metresPerUnit((north + south) / 2);
  const [wide, high] = [PREVIEW_WIDTH - 2 * SIZE.margin, PREVIEW_HEIGHT - 2 * SIZE.margin];
  const scale = Math.min(
    east > west ? wide / (east - west) : Infinity,
    south > north ? high / (south - north) : Infinity,
    // The least extent across the picture's width: a Route that long fills it.
    wide / least,
  );
  const centre = [(west + east) / 2, (north + south) / 2] as const;
  return (longitude, latitude) => {
    const [x, y] = mercator(longitude, latitude);
    return [
      PREVIEW_WIDTH / 2 + (x - centre[0]) * scale,
      PREVIEW_HEIGHT / 2 + (y - centre[1]) * scale,
    ];
  };
}

/** A mark as the picture draws it, with where its centre stands, in pixels. */
export interface PlacedMark extends PreviewMark {
  readonly x: number;
  readonly y: number;
}

/**
 * Where the picture draws its marks: at their points, but for stops that
 * would cover one another or an end — a café and the gallery above it —,
 * which are moved apart as little as needed, as the map of the application
 * moves them (`spreadApart`). An end the person picked keeps its point, and
 * every disc stays whole inside the picture. The line runs where it runs.
 */
export function placedMarks(
  drawing: PreviewDrawing,
  toPicture: PictureProjection = projectionOf(drawing),
): PlacedMark[] {
  const points = drawing.marks.map((mark) => {
    const [x, y] = toPicture(mark.longitude, mark.latitude);
    return { x, y };
  });
  const placed = spreadApart(points, MARKS_APART, {
    fixed: drawing.marks.map((mark) => mark.kind === 'end'),
    within: {
      left: PREVIEW_DISC_REACH,
      top: PREVIEW_DISC_REACH,
      right: PREVIEW_WIDTH - PREVIEW_DISC_REACH,
      bottom: PREVIEW_HEIGHT - PREVIEW_DISC_REACH,
    },
  });
  return drawing.marks.map((mark, index) => {
    const { x, y } = placed[index] ?? { x: 0, y: 0 };
    return { ...mark, x, y };
  });
}

/** The SVG of a shared Route's picture. */
export function previewSvg(shared: SharedRoute): string {
  const drawing = drawingOf(shared);
  const { line } = drawing;
  const toPicture = projectionOf(drawing);
  const marks = placedMarks(drawing, toPicture);

  const paths = line
    .filter((leg) => leg.length > 0)
    .map(
      (leg) =>
        `M${leg
          .map(([longitude, latitude]) => toPicture(longitude, latitude).map(fixed).join(' '))
          .join('L')}`,
    )
    .join('');
  const stroke = (colour: string, width: number) =>
    `<path d="${paths}" fill="none" stroke="${colour}" stroke-width="${String(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;

  const ends = marks
    .filter((mark) => mark.kind === 'end')
    .map(({ x, y }) => {
      const half = SIZE.end / 2;
      return `<rect x="${fixed(x - half)}" y="${fixed(y - half)}" width="${String(SIZE.end)}" height="${String(SIZE.end)}" rx="4" fill="${COLOURS.marker}" stroke="${COLOURS.line}" stroke-width="${String(SIZE.discEdge)}"/>`;
    });
  // The first stop is drawn last, so that it lies over any stop a crowd left beside it.
  const stops = marks
    .filter((mark) => mark.kind === 'stop')
    .reverse()
    .map(
      ({ x, y, order }) =>
        `<circle cx="${fixed(x)}" cy="${fixed(y)}" r="${String(SIZE.disc)}" fill="${COLOURS.marker}" stroke="${COLOURS.line}" stroke-width="${String(SIZE.discEdge)}"/>` +
        `<text x="${fixed(x)}" y="${fixed(y + SIZE.number * 0.36)}" text-anchor="middle" font-family="${PREVIEW_NUMBER_FAMILY}" font-size="${String(SIZE.number)}" font-weight="600" fill="${COLOURS.onMarker}">${String(order)}</text>`,
    );

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(PREVIEW_WIDTH)}" height="${String(PREVIEW_HEIGHT)}" viewBox="0 0 ${String(PREVIEW_WIDTH)} ${String(PREVIEW_HEIGHT)}">`,
    `<rect width="${String(PREVIEW_WIDTH)}" height="${String(PREVIEW_HEIGHT)}" fill="${COLOURS.ground}"/>`,
    paths === '' ? '' : stroke(COLOURS.lineCase, SIZE.lineCase) + stroke(COLOURS.line, SIZE.line),
    ...ends,
    ...stops,
    '</svg>',
  ].join('');
}

import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type RouteVersion, type SharedRoute, sharedRouteOf } from '@promenade/contracts';
import { sampleCoherentRouteVersions } from '@promenade/contracts/testing';
import { describe, expect, it } from 'vitest';

import {
  drawingOf,
  LEAST_METRES,
  PREVIEW_DISC_REACH,
  type PreviewDrawing,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  placedMarks,
  previewSvg,
  projectionOf,
} from './route-preview.ts';
import { RoutePreviewImages } from './route-preview-images.ts';

/**
 * The picture of a Route Page's link preview (S1.2-04): the walking line with
 * its numbered stops on the map's ground colour, and nothing the page leaves
 * out.
 */

const FONT_DIR = fileURLToPath(
  new URL('../../../../../design/assets/fonts/unbounded', import.meta.url),
);
const PAGE = '0d3c2b1a-9f8e-4d7c-8b6a-5f4e3d2c1b0a';

const versions = sampleCoherentRouteVersions(20261207, 300);
const shared = (version: RouteVersion): SharedRoute =>
  sharedRouteOf(version, { pageId: PAGE, name: null, timeZone: 'UTC' });

/** A version with a start and a finish taken from the position, and at least three stops at Places. */
const fromPosition = versions.find(
  (version) =>
    version.request.start.kind === 'cell' &&
    version.request.finish.kind === 'cell' &&
    version.route.stops.filter((stop) => stop.type === 'place').length >= 3,
);
/** A version whose start and finish were picked on the map. */
const picked = versions.find(
  (version) => version.request.start.kind === 'point' && version.request.finish.kind === 'point',
);

/** Text of a number as the SVG writes a coordinate. */
const written = (value: number) => String(Math.round(value * 10) / 10);

describe('what the picture draws', () => {
  it('numbers every stop at its Place as the page does, and draws the ends only where they were picked', () => {
    if (fromPosition === undefined || picked === undefined) throw new Error('No sample.');

    const away = drawingOf(shared(fromPosition));
    expect(away.marks.every((mark) => mark.kind === 'stop')).toBe(true);
    const placed = fromPosition.route.stops.flatMap((stop, index) =>
      stop.type === 'place' ? [index + 1] : [],
    );
    expect(away.marks.map((mark) => mark.order).filter((order) => placed.includes(order))).toEqual(
      placed,
    );

    const ends = drawingOf(shared(picked)).marks.filter((mark) => mark.kind === 'end');
    expect(ends).toHaveLength(2);
  });

  it('holds nothing of a start or a finish taken from the position, nor the leg that touches it', () => {
    for (const version of versions) {
      const page = shared(version);
      const drawing = drawingOf(page);
      const project = projectionOf(drawing);
      const svg = previewSvg(page);
      const { start, finish } = version.request;
      const leftOut = [
        ...(start.kind === 'cell' ? (version.legLines[0] ?? []) : []),
        ...(finish.kind === 'cell' ? (version.legLines.at(-1) ?? []) : []),
      ];
      const kept = new Set(drawing.line.flat().map(([x, y]) => `${String(x)} ${String(y)}`));
      for (const [longitude, latitude] of leftOut) {
        if (kept.has(`${String(longitude)} ${String(latitude)}`)) continue;
        const [x, y] = project(longitude, latitude);
        expect(svg).not.toContain(`${written(x)} ${written(y)}`);
      }
      for (const end of [start, finish]) {
        if (end.kind !== 'cell') continue;
        const [x, y] = project(end.centerLongitude, end.centerLatitude);
        expect(svg).not.toContain(`x="${written(x - 11)}" y="${written(y - 11)}"`);
      }
    }
  });

  it('keeps every disc whole inside the picture', () => {
    for (const version of versions.slice(0, 50)) {
      const drawing = drawingOf(shared(version));
      const project = projectionOf(drawing);
      for (const mark of drawing.marks) {
        const [x, y] = project(mark.longitude, mark.latitude);
        expect(x).toBeGreaterThanOrEqual(PREVIEW_DISC_REACH);
        expect(x).toBeLessThanOrEqual(PREVIEW_WIDTH - PREVIEW_DISC_REACH);
        expect(y).toBeGreaterThanOrEqual(PREVIEW_DISC_REACH);
        expect(y).toBeLessThanOrEqual(PREVIEW_HEIGHT - PREVIEW_DISC_REACH);
      }
    }
  });
});

/** Metres of the ground, as degrees at a latitude. */
const METRES_PER_DEGREE = 111_320;
/** Stops in a row from a point, `apart` metres from one another, eastward or northward. */
function rowOf(
  count: number,
  apart: number,
  toward: 'east' | 'north',
  latitude = 52,
): PreviewDrawing {
  const marks = Array.from({ length: count }, (_, index) => {
    const by = (index * apart) / METRES_PER_DEGREE;
    return {
      kind: 'stop' as const,
      order: index + 1,
      latitude: toward === 'north' ? latitude + by : latitude,
      longitude: toward === 'east' ? 20 + by / Math.cos((latitude * Math.PI) / 180) : 20,
    };
  });
  return {
    line: [marks.map((mark) => [mark.longitude, mark.latitude] as const)],
    marks,
  };
}

/** How far the stops of a drawing spread across the picture, in pixels. */
function spreadOf(drawing: PreviewDrawing): { across: number; down: number } {
  const project = projectionOf(drawing);
  const points = drawing.marks.map((mark) => project(mark.longitude, mark.latitude));
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    across: Math.max(...xs) - Math.min(...xs),
    down: Math.max(...ys) - Math.min(...ys),
  };
}

describe('the frame of the picture', () => {
  it('fits a short Route to the picture: its stops fill most of it', () => {
    // Four stops over 450 metres, east to west, and over 300 metres, south to north.
    expect(spreadOf(rowOf(4, 150, 'east')).across).toBeGreaterThan(0.85 * PREVIEW_WIDTH);
    expect(spreadOf(rowOf(4, 100, 'north')).down).toBeGreaterThan(0.75 * PREVIEW_HEIGHT);
  });

  it('keeps neighbouring stops of a short Route apart, each number on its own disc', () => {
    const project = projectionOf(rowOf(4, 150, 'east'));
    const xs = rowOf(4, 150, 'east').marks.map((mark) => project(mark.longitude, mark.latitude)[0]);
    for (const [index, x] of xs.slice(1).entries()) {
      expect(x - (xs[index] ?? 0)).toBeGreaterThan(2 * PREVIEW_DISC_REACH);
    }
  });

  it(`draws a Route of one stop, or of stops a few metres apart, no larger than one ${String(LEAST_METRES)} metres across`, () => {
    const one = rowOf(1, 0, 'east');
    const [only] = one.marks;
    if (only === undefined) throw new Error('No stop.');
    expect(projectionOf(one)(only.longitude, only.latitude)).toEqual([
      PREVIEW_WIDTH / 2,
      PREVIEW_HEIGHT / 2,
    ]);
    // Two stops ten metres apart: a few dozen pixels, as on a map of the street they stand in.
    const near = spreadOf(rowOf(2, 10, 'north'));
    expect(near.down).toBeLessThan(PREVIEW_HEIGHT / 10);
    expect(near.down).toBeGreaterThan(0);
  });
});

/** The least distance between the centres of two marks as the picture draws them, in pixels. */
function closestOf(drawing: PreviewDrawing): number {
  const marks = placedMarks(drawing);
  let least = Infinity;
  for (const [index, one] of marks.entries()) {
    for (const other of marks.slice(index + 1)) {
      least = Math.min(least, Math.hypot(one.x - other.x, one.y - other.y));
    }
  }
  return least;
}

/** `drawing` with a stop at the end of its line, `metres` north of its last stop. */
function withNeighbour(drawing: PreviewDrawing, metres: number): PreviewDrawing {
  const last = drawing.marks.at(-1);
  if (last === undefined) throw new Error('No stop.');
  const neighbour = {
    kind: 'stop' as const,
    order: last.order + 1,
    longitude: last.longitude,
    latitude: last.latitude + metres / METRES_PER_DEGREE,
  };
  return { line: drawing.line, marks: [...drawing.marks, neighbour] };
}

describe('marks of stops that stand close', () => {
  it('moves them off one another, so that every number is on its own disc', () => {
    const crowds = [
      rowOf(2, 5, 'north'),
      rowOf(5, 8, 'east'),
      rowOf(3, 0, 'east'),
      // Two stops a few metres apart at the edge of a Route that fills the picture.
      withNeighbour(rowOf(4, 150, 'north'), 6),
      withNeighbour(rowOf(4, 150, 'east'), 4),
    ];
    for (const drawing of crowds) {
      expect(closestOf(drawing)).toBeGreaterThanOrEqual(2 * PREVIEW_DISC_REACH);
    }
  });

  it('keeps every disc whole inside the picture once moved', () => {
    const crowds = [
      withNeighbour(rowOf(4, 150, 'north'), 6),
      withNeighbour(rowOf(4, 150, 'east'), 4),
      ...versions.slice(0, 50).map((version) => drawingOf(shared(version))),
    ];
    for (const drawing of crowds) {
      for (const mark of placedMarks(drawing)) {
        expect(mark.x).toBeGreaterThanOrEqual(PREVIEW_DISC_REACH);
        expect(mark.x).toBeLessThanOrEqual(PREVIEW_WIDTH - PREVIEW_DISC_REACH);
        expect(mark.y).toBeGreaterThanOrEqual(PREVIEW_DISC_REACH);
        expect(mark.y).toBeLessThanOrEqual(PREVIEW_HEIGHT - PREVIEW_DISC_REACH);
      }
    }
  });

  it('keeps an end the person picked where it is, and moves a stop off it', () => {
    const drawing = rowOf(3, 150, 'east');
    const [first] = drawing.marks;
    if (first === undefined) throw new Error('No stop.');
    const end = { ...first, kind: 'end' as const, order: 0 };
    const withEnd = { line: drawing.line, marks: [end, ...drawing.marks] };
    const [placedEnd, placedFirst] = placedMarks(withEnd);
    const [x, y] = projectionOf(withEnd)(end.longitude, end.latitude);
    expect(placedEnd).toMatchObject({ kind: 'end', x, y });
    expect(Math.hypot((placedFirst?.x ?? x) - x, (placedFirst?.y ?? y) - y)).toBeGreaterThan(
      PREVIEW_DISC_REACH,
    );
  });

  it('leaves marks with room between them at their points', () => {
    const drawing = rowOf(4, 150, 'east');
    const project = projectionOf(drawing);
    for (const mark of placedMarks(drawing)) {
      const [x, y] = project(mark.longitude, mark.latitude);
      expect([mark.x, mark.y]).toEqual([x, y]);
    }
  });
});

describe('the PNG', () => {
  /** One renderer for the pictures of the repository's fonts: it decompresses them once. */
  const drawn = new RoutePreviewImages(FONT_DIR);

  it('is drawn from the WOFF2 fonts of the repository: every disc holds its number', async () => {
    if (fromPosition === undefined) throw new Error('No sample.');
    const page = shared(fromPosition);
    const image = await drawn.render(page);
    const png = await drawn.png(page);

    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([image.width, image.height]).toEqual([PREVIEW_WIDTH, PREVIEW_HEIGHT]);
    const drawing = drawingOf(page);
    const project = projectionOf(drawing);
    const { pixels } = image;
    const dark = (x: number, y: number) => {
      const at = (Math.round(y) * image.width + Math.round(x)) * 4;
      const [r = 255, g = 255, b = 255] = pixels.subarray(at, at + 3);
      return r + g + b < 200;
    };
    // The first stop lies over the others; its number is ink on the white of its disc.
    const first = drawing.marks.find((mark) => mark.kind === 'stop');
    if (first === undefined) throw new Error('No stop.');
    const [cx, cy] = project(first.longitude, first.latitude);
    let ink = 0;
    for (let dx = -12; dx <= 12; dx += 1) {
      for (let dy = -12; dy <= 12; dy += 1) if (dark(cx + dx, cy + dy)) ink += 1;
    }
    expect(ink).toBeGreaterThan(20);
  });

  it('draws the number of each of two stops a few metres apart on a disc of its own', async () => {
    if (fromPosition === undefined) throw new Error('No sample.');
    const page = shared(fromPosition);
    // The Place of the second stop stands five metres north of the Place of the first.
    const [one, two] = page.stops.filter((stop) => stop.type === 'place');
    if (one?.type !== 'place' || two?.type !== 'place') throw new Error('No Places.');
    const near = page.places.find((place) => place.placeId === one.placeId);
    if (near === undefined) throw new Error('No Place.');
    const close: SharedRoute = {
      ...page,
      places: page.places.map((place) =>
        place.placeId === two.placeId
          ? {
              ...place,
              location: {
                latitude: near.location.latitude + 5 / METRES_PER_DEGREE,
                longitude: near.location.longitude,
              },
            }
          : place,
      ),
    };
    const image = await drawn.render(close);
    // Read once: each read of `pixels` copies the whole picture.
    const { pixels, width } = image;
    const pixel = (x: number, y: number) => {
      const at = (Math.round(y) * width + Math.round(x)) * 4;
      const [r = 0, g = 0, b = 0] = pixels.subarray(at, at + 3);
      return r + g + b;
    };
    const placed = placedMarks(drawingOf(close));
    const both = [one, two].map((stop) => {
      const mark = placed.find((each) => each.order === page.stops.indexOf(stop) + 1);
      if (mark === undefined) throw new Error('No mark.');
      return mark;
    });
    const [first, second] = both;
    if (first === undefined || second === undefined) throw new Error('No marks.');
    expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThanOrEqual(
      2 * PREVIEW_DISC_REACH,
    );
    for (const mark of both) {
      // Ink of the number at the centre, the white of its own disc around it.
      let ink = 0;
      for (let dx = -12; dx <= 12; dx += 1) {
        for (let dy = -12; dy <= 12; dy += 1) if (pixel(mark.x + dx, mark.y + dy) < 200) ink += 1;
      }
      expect(ink).toBeGreaterThan(20);
      expect(pixel(mark.x - 20, mark.y)).toBeGreaterThan(700);
      expect(pixel(mark.x + 20, mark.y)).toBeGreaterThan(700);
    }
  });

  it('removes the folder of its decompressed fonts when it is let go, and makes it again when asked', async () => {
    if (picked === undefined) throw new Error('No sample.');
    const images = new RoutePreviewImages(FONT_DIR);
    const folder = dirname((await images.loadFonts())[0] ?? '');
    expect(existsSync(folder)).toBe(true);

    images.dispose();
    expect(existsSync(folder)).toBe(false);

    expect((await images.png(shared(picked))).byteLength).toBeGreaterThan(0);
    const again = dirname((await images.loadFonts())[0] ?? '');
    images.dispose();
    expect(existsSync(again)).toBe(false);
  });

  it('refuses a folder without WOFF2 fonts, and tries again at the next picture', async () => {
    if (picked === undefined) throw new Error('No sample.');
    const images = new RoutePreviewImages(fileURLToPath(new URL('.', import.meta.url)));
    await expect(images.png(shared(picked))).rejects.toThrow(/No WOFF2 font/);
    await expect(images.png(shared(picked))).rejects.toThrow(/No WOFF2 font/);
  });
});

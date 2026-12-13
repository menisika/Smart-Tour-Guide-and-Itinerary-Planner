/// <reference types="vite/client" />
import { translate } from '@promenade/i18n';
import axe from 'axe-core';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import area from '../../scripts/map-test-area/fixture/test-area.json';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { fontNames } from '../ui/theme/fonts';
import { ThemeProvider } from '../ui/theme/theme';
import type { Scheme } from '../ui/tokens.generated';
import { MapView, type MapBounds, type MapPadding, type MapPosition, type MapRoute } from './index';
import { BASE_ATTRIBUTE, DRAWN_ATTRIBUTE, mapIn, type WebMap } from './web-engine';

/**
 * The map in a real browser: MapLibre GL JS draws a test area of real
 * OpenStreetMap data from an archive it reads by range requests, with the
 * approved style, the glyph ranges of the application and a Route on top.
 * A DOM without a renderer can show none of this.
 *
 * The area is the fixture of `scripts/map-test-area`, whose record says what
 * it holds: this file names no place and reads none of its names.
 *
 * Without settings the archive is the fixture itself, served by the server of
 * the tests — which answers range requests as a bucket does. With the address
 * of the fixture in the public bucket of the local environment it is read
 * from there, which is the proof the step asks for:
 *
 *   node apps/mobile/scripts/map-test-area/cut.mjs --bbox … --source … --put
 *   VITE_MAP_TEST_ARCHIVE=http://localhost:8333/promenade-public/map-test-area/test-area.pmtiles \
 *     pnpm exec vitest run --project mobile-browser apps/mobile/src/map
 *
 * `VITE_MAP_TEST_SCREENSHOT` names a file to save a picture of the map to.
 *
 * The test of a small city in the frame of a phone can be run on a published
 * city instead of a piece of the fixture: `VITE_MAP_TEST_CITY_ARCHIVE` is the
 * address of its archive (`GET /api/cities/<city>/map`) and
 * `VITE_MAP_TEST_CITY_BOUNDS` its bounds, `west,south,east,north`.
 */
const ARCHIVE =
  (import.meta.env.VITE_MAP_TEST_ARCHIVE as string | undefined) ??
  new URL('../../scripts/map-test-area/fixture/test-area.pmtiles', import.meta.url).href;
const SCREENSHOT = import.meta.env.VITE_MAP_TEST_SCREENSHOT as string | undefined;
const CITY_ARCHIVE = import.meta.env.VITE_MAP_TEST_CITY_ARCHIVE as string | undefined;
const CITY_BOUNDS = import.meta.env.VITE_MAP_TEST_CITY_BOUNDS as string | undefined;

// The files that ship with the application, where the server of the tests
// has them: the glyph ranges in the folder of the assets, and the worker of
// MapLibre GL JS in its package. The image serves copies of the same files
// under `/map-files` (`shipping/copy-web-files.mjs`, proven by its own test).
vi.mock('./map-files', async (original) => ({
  ...(await original<typeof import('./map-files')>()),
  WEB_MAP_FILES: {
    glyphs: '/assets/map/glyphs/{fontstack}/{range}.pbf',
    worker: '/node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs',
  },
}));

const fontFiles = import.meta.glob<string>(
  '../../node_modules/@expo-google-fonts/{onest,unbounded,source-serif-4}/*/*.ttf',
  { eager: true, query: '?url', import: 'default' },
);

const BOUNDS = area.bounds as unknown as MapBounds;
const [WEST, SOUTH, EAST, NORTH] = BOUNDS;
/** A point of the area by how far across and how far up it lies, from 0 to 1. */
const at = (across: number, up: number): MapPosition => [
  WEST + (EAST - WEST) * across,
  SOUTH + (NORTH - SOUTH) * up,
];

const START = at(0.22, 0.3);
const STOPS = [at(0.4, 0.58), at(0.62, 0.42), at(0.76, 0.7)] as const;
const chosen: MapRoute = {
  id: 'chosen',
  emphasis: 'chosen',
  legLines: [
    [START, at(0.3, 0.52), STOPS[0]],
    [STOPS[0], at(0.52, 0.56), STOPS[1]],
    [STOPS[1], at(0.72, 0.5), STOPS[2]],
  ],
  stops: [
    { id: 'a', order: 1, position: STOPS[0], kind: 'place', label: 'First stop' },
    { id: 'b', order: 2, position: STOPS[1], kind: 'break', label: 'Second stop' },
    { id: 'c', order: 3, position: STOPS[2], kind: 'place', label: 'Third stop' },
  ],
};
const other: MapRoute = {
  id: 'other',
  emphasis: 'other',
  legLines: [[START, at(0.3, 0.2), at(0.6, 0.18)]],
  stops: [{ id: 'd', order: 1, position: at(0.6, 0.18), kind: 'place', label: 'Another stop' }],
};

const CYRILLIC = /[Ѐ-ӿ]/;
const LATIN = /[a-z]/i;

let root: Root | undefined;
let host: HTMLElement | undefined;

interface Shown {
  readonly language: string;
  readonly scheme?: Scheme;
  readonly onStopPress?: (routeId: string, stopId: string) => void;
  readonly onPick?: (position: MapPosition) => void;
  readonly pickKeys?: string;
  readonly padding?: MapPadding;
  readonly routes?: readonly MapRoute[];
  /** What the map is asked to show, and from which archive; the test area unless given. */
  readonly bounds?: MapBounds;
  /** `null` for a map that has not been told its archive yet. */
  readonly archive?: string | null;
  /** The base map alone: no Route, no start, nobody on it. */
  readonly bare?: boolean;
  /** The size of the frame the map is given; a wide one unless given. */
  readonly size?: { readonly width: number; readonly height: number };
}

function view({
  language,
  scheme = 'light',
  onStopPress,
  onPick,
  pickKeys,
  padding,
  routes = [chosen, other],
  bounds = BOUNDS,
  archive = ARCHIVE,
  bare = false,
}: Shown) {
  return (
    <ThemeProvider scheme={scheme}>
      <LocaleProvider locale={language}>
        <MapView
          source={archive === null ? null : { archiveUrl: archive, attribution: area.attribution }}
          language={language}
          bounds={bounds}
          routes={bare ? [] : routes}
          {...(padding === undefined ? {} : { padding })}
          {...(bare ? {} : { start: START, me: at(0.26, 0.42) })}
          {...(onStopPress === undefined ? {} : { onStopPress })}
          {...(onPick === undefined ? {} : { onPick })}
          {...(pickKeys === undefined ? {} : { pickKeys })}
          accessibilityLabel={translate(language, 'map.label')}
        />
      </LocaleProvider>
    </ThemeProvider>
  );
}

/** The map the component started, once everything it was asked for is drawn. */
async function drawn(): Promise<{ map: WebMap; frame: HTMLElement }> {
  // Started — or failed to start, which is told at once and in its own words.
  await expect
    .poll(() => errors.length > 0 || host?.querySelector(`[${DRAWN_ATTRIBUTE}]`) != null, {
      timeout: 30_000,
    })
    .toBe(true);
  expect(errors).toEqual([]);
  const frame = host?.querySelector<HTMLElement>(`[${DRAWN_ATTRIBUTE}]`);
  const map = frame == null ? undefined : mapIn(frame);
  if (frame == null || map === undefined) throw new Error('No map was started.');
  await map.settled();
  await expect.poll(() => frame.getAttribute(DRAWN_ATTRIBUTE), { timeout: 30_000 }).toBe('true');
  return { map, frame };
}

async function show(shown: Shown) {
  const { width, height } = shown.size ?? { width: 960, height: 640 };
  host = document.createElement('div');
  host.style.cssText = `display:flex;flex-direction:column;width:${width}px;height:${height}px`;
  document.body.append(host);
  root = createRoot(host);
  root.render(view(shown));
  return drawn();
}

/** The map again, once it is drawn for a frame of this size. */
async function redrawnAt(map: WebMap, frame: HTMLElement, width: number, height: number) {
  await expect
    .poll(
      () => {
        const canvas = frame.querySelector('canvas');
        return [canvas?.clientWidth, canvas?.clientHeight];
      },
      { timeout: 30_000 },
    )
    .toEqual([width, height]);
  await map.settled();
  await expect.poll(() => frame.getAttribute(DRAWN_ATTRIBUTE), { timeout: 30_000 }).toBe('true');
}

/** Whether the whole of the test area lies in the frame, clear of what covers it. */
function areaInFrame(map: WebMap, frame: HTMLElement, covered: MapPadding = {}) {
  const corners = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)].map((corner) => map.placeOf(corner));
  return corners.every(
    (corner) =>
      corner.x >= (covered.left ?? 0) &&
      corner.x <= frame.clientWidth - (covered.right ?? 0) &&
      corner.y >= (covered.top ?? 0) &&
      corner.y <= frame.clientHeight - (covered.bottom ?? 0),
  );
}

/** How many points of the frame the test area is wide. */
const areaAcross = (map: WebMap) => map.placeOf(at(1, 0)).x - map.placeOf(at(0, 0)).x;

/** The files the page has asked for whose address ends this way. */
const asked = (ending: string) =>
  performance
    .getEntriesByType('resource')
    .map((entry) => entry.name)
    .filter((name) => name.split('?')[0]?.endsWith(ending));

/** Saves a picture of the map where `VITE_MAP_TEST_SCREENSHOT` says, marked with what it shows. */
async function picture(mark?: string) {
  if (SCREENSHOT === undefined || host === undefined) return;
  const path = mark === undefined ? SCREENSHOT : SCREENSHOT.replace(/(\.\w+)$/, `.${mark}$1`);
  await page.screenshot({ path, element: host });
}

const errors: unknown[][] = [];

beforeAll(async () => {
  document.documentElement.lang = 'en';
  document.title = 'The map';
  // MapLibre reports a tile, a glyph range or a style it could not use here.
  vi.spyOn(console, 'error').mockImplementation((...told) => {
    errors.push(told);
  });
  // The faces of the product, so that a mark is drawn as the design draws it.
  await Promise.all(
    fontNames.map(async (name) => {
      const url = Object.entries(fontFiles).find(([path]) => path.endsWith(`/${name}.ttf`))?.[1];
      if (url === undefined) throw new Error(`No font file for ${name}`);
      const face = new FontFace(name, `url(${url})`);
      document.fonts.add(await face.load());
    }),
  );
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  errors.length = 0;
  performance.clearResourceTimings();
});

describe('the map of the web, drawn by MapLibre GL JS from an archive read by range requests', () => {
  it('draws the streets of the test area with their names in Cyrillic, the Route with its stops in order, and who the data is by', async () => {
    const { map, frame } = await show({ language: 'ru' });

    // The base map: streets of the area, from the archive.
    expect(map.drawn(['street-major', 'street-mid', 'street-minor']).length).toBeGreaterThan(0);
    expect(asked('.pmtiles').length).toBeGreaterThan(0);

    // Their names, as the renderer wrote them: in Cyrillic letters, from the
    // range that ships with the application, and none in Latin — every street
    // of the area has a name in the language of the person or a local one.
    const names = map.names('street-names');
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => CYRILLIC.test(name))).toBe(true);
    expect(asked('/1024-1279.pbf')).toHaveLength(1);

    // The Route: the line of every leg, and the line of the other option beneath it.
    expect(map.drawn(['line']).map((feature) => feature.properties.route)).toContain('chosen');
    expect(map.drawn(['line-other']).map((feature) => feature.properties.route)).toContain('other');
    // The start, a sign with its name, which a screen reader reads as one.
    const ends = [...frame.querySelectorAll<HTMLElement>('[data-testid="map-terminus"]')];
    expect(ends.map((end) => end.getAttribute('aria-label'))).toEqual([
      translate('ru', 'map.terminus.start'),
    ]);

    // Its stops in order, standing on the map where the Route has them; the stop of the other
    // option is a faint picture, which neither a pointer nor a screen reader reaches.
    const stops = [...frame.querySelectorAll<HTMLElement>('[data-testid="map-stop"]')];
    expect(stops.map((stop) => stop.getAttribute('aria-label'))).toEqual([
      translate('ru', 'map.stop', { order: 1, name: 'First stop' }),
      translate('ru', 'map.stop', { order: 2, name: 'Second stop' }),
      translate('ru', 'map.stop', { order: 3, name: 'Third stop' }),
    ]);
    const faint = [...frame.querySelectorAll<HTMLElement>('[data-testid="map-stop-faint"]')];
    expect(faint).toHaveLength(1);
    expect(faint.every((mark) => mark.closest('[aria-hidden="true"]') !== null)).toBe(true);
    // It is faint by its disc: the number on it is drawn at its full strength, to be read.
    const numeral = [...(faint[0]?.querySelectorAll<HTMLElement>('*') ?? [])].find(
      (node) => node.childElementCount === 0 && /^\d+$/u.test(node.textContent),
    );
    expect(numeral).toBeDefined();
    for (
      let node: Element | null = numeral ?? null;
      node !== null && node !== frame;
      node = node.parentElement
    ) {
      expect(getComputedStyle(node).opacity).toBe('1');
    }
    const within = frame.getBoundingClientRect();
    const centres = stops.map((stop) => {
      const box = stop.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    for (const centre of centres) {
      expect(centre.x).toBeGreaterThan(within.left);
      expect(centre.x).toBeLessThan(within.right);
      expect(centre.y).toBeGreaterThan(within.top);
      expect(centre.y).toBeLessThan(within.bottom);
    }
    // West to east, as the stops lie.
    expect(centres.map((centre) => centre.x)).toEqual(
      [...centres.map((centre) => centre.x)].sort((a, b) => a - b),
    );

    // Who the data is by: in sight, on the map, in the words that came with the archive.
    const credit = host?.querySelector<HTMLElement>('[data-testid="map-attribution"]');
    expect(credit?.textContent).toBe(area.attribution);
    const creditBox = credit?.getBoundingClientRect();
    expect(creditBox?.width).toBeGreaterThan(0);
    expect(creditBox?.bottom).toBeLessThanOrEqual(within.bottom);
    expect(creditBox?.right).toBeLessThanOrEqual(within.right);

    expect(errors).toEqual([]);
    await picture();
  });

  it('writes the names in Latin letters for a person who reads English, where the map data has them', async () => {
    // Without a Route: a Route holds the room of its line against the names of the streets
    // (`line-room`), and the streets of the area with a Latin name are the ones it crosses.
    const { map } = await show({ language: 'en', bare: true });

    // In Latin letters where the map data has the name in English, and by the
    // local name — in Cyrillic — where it has not (`I18N-2`): the area holds
    // streets of both kinds.
    const names = map.names('street-names');
    expect(names.some((name) => LATIN.test(name) && !CYRILLIC.test(name))).toBe(true);
    expect(names.some((name) => CYRILLIC.test(name))).toBe(true);
    expect(asked('/0-255.pbf')).toHaveLength(1);
    expect(errors).toEqual([]);
    await picture('en');
  });

  it('tells the screen the stop that was pressed, and the point picked where no stop is', async () => {
    const onStopPress = vi.fn();
    const onPick = vi.fn();
    const { frame } = await show({ language: 'en', onStopPress, onPick });

    const second = frame.querySelector<HTMLElement>(
      `[aria-label="${translate('en', 'map.stop', { order: 2, name: 'Second stop' })}"]`,
    );
    second?.click();
    expect(onStopPress).toHaveBeenCalledWith('chosen', 'b');
    // A press on a mark picks no point.
    expect(onPick).not.toHaveBeenCalled();

    const canvas = frame.querySelector('canvas');
    const box = frame.getBoundingClientRect();
    const where = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 6 };
    for (const type of ['mousedown', 'mouseup', 'click']) {
      canvas?.dispatchEvent(new MouseEvent(type, { ...where, bubbles: true, cancelable: true }));
    }
    expect(onPick).toHaveBeenCalledTimes(1);
    const [[picked]] = onPick.mock.calls as [[MapPosition]];
    // The middle of the map from west to east, in its northern part.
    expect(picked[0]).toBeCloseTo((WEST + EAST) / 2, 3);
    expect(picked[1]).toBeGreaterThan((SOUTH + NORTH) / 2);
    expect(picked[1]).toBeLessThan(NORTH + (NORTH - SOUTH));
  });

  it('lets a keyboard pick a point: the arrow keys move the map, and Enter puts the point on the square at the middle of what is not covered', async () => {
    const onPick = vi.fn();
    const keys = translate('en', 'map.pick.start');
    const covered = { bottom: 300 };
    const shown = { language: 'en', onPick, pickKeys: keys, padding: covered } as const;
    const { map, frame } = await show(shown);
    const canvas = frame.querySelector('canvas');
    const ring = () => host?.querySelector<HTMLElement>('[data-testid="map-key-focus"]') ?? null;
    expect(canvas?.getAttribute('aria-description')).toBe(keys);
    expect(ring()).toBeNull();

    // The map is reached by Tab, from what comes before it on the page.
    const before = document.createElement('button');
    host?.before(before);
    before.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(canvas);
    await expect.poll(ring).not.toBeNull();
    // The ring goes round what is not covered, with the square and the keys at its middle.
    const within = frame.getBoundingClientRect();
    const box = ring()?.getBoundingClientRect();
    expect(box?.top).toBeCloseTo(within.top, 0);
    expect(box?.bottom).toBeCloseTo(within.bottom - covered.bottom, 0);
    expect(ring()?.textContent).toBe(keys);

    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledTimes(1);
    const [[first]] = onPick.mock.calls as [[MapPosition]];
    const place = map.placeOf(first);
    expect(place.x).toBeCloseTo(within.width / 2, 0);
    expect(place.y).toBeCloseTo((within.height - covered.bottom) / 2, 0);

    // The arrow keys move the map; the next point is to the east of the first.
    await userEvent.keyboard('{ArrowRight}');
    await map.settled();
    await userEvent.keyboard(' ');
    expect(onPick).toHaveBeenCalledTimes(2);
    const [, [second]] = onPick.mock.calls as [[MapPosition], [MapPosition]];
    expect(second[0]).toBeGreaterThan(first[0]);
    expect(second[1]).toBeCloseTo(first[1], 6);

    // Once no point is picked, Enter is not the map's, and the ring has no square.
    root?.render(view({ language: 'en', padding: covered }));
    await expect.poll(() => canvas?.hasAttribute('aria-description')).toBe(false);
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(ring()?.textContent).toBe('');

    // The focus leaves the map, and the ring with it.
    await userEvent.tab({ shift: true });
    await expect.poll(ring).toBeNull();
    before.remove();
  });

  it.each(['dark', 'sun'] as const)('draws the same map in the "%s" theme', async (scheme) => {
    const { map } = await show({ language: 'ru', scheme });

    expect(map.drawn(['street-major', 'street-mid', 'street-minor']).length).toBeGreaterThan(0);
    expect(map.names('street-names').length).toBeGreaterThan(0);
    expect(map.drawn(['line']).length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await picture(scheme);
  });

  it('fits what it shows into its frame again whenever the frame changes size', async () => {
    const { map, frame } = await show({ language: 'en' });
    if (host === undefined) throw new Error('No page.');
    expect(areaInFrame(map, frame)).toBe(true);
    const across = areaAcross(map);

    // A form comes up and leaves the map a strip.
    host.style.height = '200px';
    await redrawnAt(map, frame, 960, 200);
    expect(areaInFrame(map, frame)).toBe(true);
    expect(areaAcross(map)).toBeLessThan(across);

    // The map takes the page: the area fills the frame again, as large as it was.
    host.style.height = '640px';
    await redrawnAt(map, frame, 960, 640);
    expect(areaInFrame(map, frame)).toBe(true);
    expect(areaAcross(map)).toBeCloseTo(across, 0);

    // A narrow phone.
    host.style.width = '390px';
    await redrawnAt(map, frame, 390, 640);
    expect(areaInFrame(map, frame)).toBe(true);
    expect(errors).toEqual([]);
  });

  it('fits what it shows into the part of the frame that nothing covers, and credits the data above the covered bottom', async () => {
    const covered = { bottom: 300, top: 40 };
    const { map, frame } = await show({ language: 'en', padding: covered });

    expect(areaInFrame(map, frame, covered)).toBe(true);
    // Every stop of the Route stands in what is left of the frame.
    const within = frame.getBoundingClientRect();
    for (const stop of frame.querySelectorAll<HTMLElement>('[data-testid="map-stop"]')) {
      const box = stop.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(within.bottom - covered.bottom);
      expect(box.top).toBeGreaterThanOrEqual(within.top + covered.top);
    }
    const credit = host?.querySelector<HTMLElement>('[data-testid="map-attribution"]');
    expect(credit?.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      within.bottom - covered.bottom,
    );
    await picture('covered');

    // The sheet goes down: the area takes the whole frame.
    const across = areaAcross(map);
    root?.render(view({ language: 'en' }));
    await expect.poll(() => areaAcross(map), { timeout: 30_000 }).toBeGreaterThan(across * 1.2);
    await map.settled();
    expect(areaInFrame(map, frame)).toBe(true);
    expect(errors).toEqual([]);
  });

  it('writes the name of the start inside the part of the frame in sight: no edge cuts it and no control covers it', async () => {
    // The start at the east edge of what is shown, and a control over the west of the frame.
    const covered = { left: 58 };
    // A strip wider than the frame is, so that its east edge is the frame's.
    const [west, south] = at(-0.3, 0.29);
    const [, north] = at(0.22, 0.31);
    const { map, frame } = await show({
      language: 'en',
      bounds: [west, south, START[0], north],
      padding: covered,
      size: { width: 300, height: 260 },
    });
    const name = frame.querySelector<HTMLElement>('[data-testid="map-terminus-name"]');
    const written = name?.firstElementChild;
    if (name == null || written == null) throw new Error('The start has no name.');
    // No room at the right of the start for its name: it is written elsewhere, and whole.
    expect(frame.clientWidth - map.placeOf(START).x).toBeLessThan(
      written.getBoundingClientRect().width + 12,
    );
    await expect.poll(() => getComputedStyle(name).opacity).toBe('1');
    const within = frame.getBoundingClientRect();
    const box = written.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(within.left + covered.left);
    expect(box.right).toBeLessThanOrEqual(within.right);
    expect(box.top).toBeGreaterThanOrEqual(within.top);
    expect(box.bottom).toBeLessThanOrEqual(within.bottom);
    await picture('start-name-at-edge');
  });

  it('keeps stops a few metres apart from standing on one another: each is seen, reached and large enough to press', async () => {
    // A café, the hall above it and the shop next door, and one stop far from the three.
    const door = at(0.5, 0.5);
    const crowded: MapRoute = {
      id: 'crowded',
      emphasis: 'chosen',
      legLines: [[START, door, at(0.8, 0.7)]],
      stops: [
        { id: 'cafe', order: 1, position: door, kind: 'break', label: 'The café' },
        { id: 'hall', order: 2, position: door, kind: 'place', label: 'The hall' },
        {
          id: 'shop',
          order: 3,
          position: [door[0] + 0.00004, door[1]],
          kind: 'place',
          label: 'The shop',
        },
        { id: 'mill', order: 4, position: at(0.8, 0.7), kind: 'place', label: 'The mill' },
      ],
    };
    const onStopPress = vi.fn();
    const { frame } = await show({ language: 'en', routes: [crowded], onStopPress });
    const stops = [...frame.querySelectorAll<HTMLElement>('[data-testid="map-stop"]')];
    expect(stops).toHaveLength(4);

    // What the accessibility check of the pages measures (WCAG 2.2, 2.5.8).
    const results = await axe.run(frame, {
      runOnly: { type: 'rule', values: ['target-size'] },
      resultTypes: ['violations', 'incomplete'],
    });
    expect(results.violations.flatMap((found) => found.nodes.map((node) => node.target))).toEqual(
      [],
    );
    expect(results.incomplete.flatMap((found) => found.nodes.map((node) => node.target))).toEqual(
      [],
    );

    const boxes = stops.map((stop) => stop.getBoundingClientRect());
    for (const [index, stop] of stops.entries()) {
      const box = boxes[index];
      if (box === undefined) throw new Error('A stop has no box.');
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
      // No other stop lies over any of it.
      for (const other of boxes.slice(index + 1)) {
        const apart =
          other.left >= box.right - 0.5 ||
          other.right <= box.left + 0.5 ||
          other.top >= box.bottom - 0.5 ||
          other.bottom <= box.top + 0.5;
        expect(apart).toBe(true);
      }
      // A pointer at its middle reaches it, and a press there is its own.
      const reached = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      expect(reached?.closest('[data-testid="map-stop"]')).toBe(stop);
      // The keyboard reaches it too.
      stop.focus();
      expect(document.activeElement).toBe(stop);
    }
    // The stop with room around it is as large as any control.
    expect(boxes[3]?.width).toBe(44);

    stops[0]?.click();
    stops[1]?.click();
    expect(onStopPress.mock.calls).toEqual([
      ['crowded', 'cafe'],
      ['crowded', 'hall'],
    ]);
    await picture('crowded');
    expect(errors).toEqual([]);
  });

  it('keeps a stop the edge of the frame cuts, or a sheet stands over, out of reach until the map shows it whole', async () => {
    const onStopPress = vi.fn();
    const { map, frame } = await show({ language: 'en', routes: [chosen], onStopPress });
    // Where a stop stands with its middle a few points above the bottom edge of the frame.
    const [bottom, top] = [map.placeOf(at(0.5, 0)).y, map.placeOf(at(0.5, 1)).y];
    const up = (frame.clientHeight - 6 - bottom) / (top - bottom);
    // A second Route looked at, as a person can press its stops: an option only offered beside
    // it has faint stops, which nothing reaches anyway.
    const cut: MapRoute = {
      id: 'beside',
      emphasis: 'chosen',
      legLines: [[START, at(0.5, up), at(0.5, -0.6)]],
      stops: [
        { id: 'edge', order: 1, position: at(0.5, up), kind: 'place', label: 'At the edge' },
        { id: 'far', order: 2, position: at(0.5, -0.6), kind: 'place', label: 'Far south' },
      ],
    };
    const stop = async (label: string) => {
      const selector = `[data-testid="map-stop"][aria-label*="${label}"]`;
      await expect
        .poll(() => frame.querySelector<HTMLElement>(selector), { timeout: 30_000 })
        .not.toBeNull();
      const found = frame.querySelector<HTMLElement>(selector);
      if (found === null) throw new Error(`The stop "${label}" is not on the map.`);
      return found;
    };
    const reached = (element: HTMLElement) => element.closest('[inert]') === null;

    // The camera stays where it was: half of the stop is below the frame.
    root?.render(view({ language: 'en', routes: [chosen, cut], onStopPress }));
    const atEdge = await stop('At the edge');
    const farSouth = await stop('Far south');
    await expect.poll(() => reached(atEdge)).toBe(false);
    const seen = atEdge.getBoundingClientRect();
    expect(seen.bottom).toBeGreaterThan(frame.getBoundingClientRect().bottom);
    // The stops of the chosen Route are in sight and reached, and no target is cut.
    const chosenStops = [...frame.querySelectorAll<HTMLElement>('[data-testid="map-stop"]')].filter(
      (element) => element !== atEdge && element !== farSouth,
    );
    expect(chosenStops).toHaveLength(3);
    expect(chosenStops.every(reached)).toBe(true);
    const results = await axe.run(frame, {
      runOnly: { type: 'rule', values: ['target-size'] },
      resultTypes: ['violations', 'incomplete'],
    });
    expect(results.violations.flatMap((found) => found.nodes.map((node) => node.target))).toEqual(
      [],
    );
    expect(results.incomplete.flatMap((found) => found.nodes.map((node) => node.target))).toEqual(
      [],
    );
    // A press on the part in sight falls through to the map, and the keyboard passes it by.
    const pressed = document.elementFromPoint(seen.left + seen.width / 2, seen.top + 4);
    expect(pressed?.closest('[data-testid="map-stop"]') ?? null).toBeNull();
    atEdge.focus();
    expect(document.activeElement).not.toBe(atEdge);

    // The map is asked to show more of the south: the stop is whole, and reached.
    const wider: MapBounds = [WEST, SOUTH - (NORTH - SOUTH) * 0.4, EAST, NORTH];
    root?.render(view({ language: 'en', routes: [chosen, cut], onStopPress, bounds: wider }));
    await expect.poll(() => reached(atEdge), { timeout: 30_000 }).toBe(true);
    await map.settled();
    atEdge.focus();
    expect(document.activeElement).toBe(atEdge);
    atEdge.click();
    expect(onStopPress.mock.calls).toEqual([['beside', 'edge']]);

    // A control of the page floats over half of it — a back button over the map.
    const whole = atEdge.getBoundingClientRect();
    const hostBox = host?.getBoundingClientRect();
    if (host === undefined || hostBox === undefined) throw new Error('The map has no host.');
    host.style.position = 'relative';
    const control = document.createElement('button');
    control.textContent = 'Back';
    control.style.cssText = `position:absolute;width:44px;height:44px;left:${
      whole.left - hostBox.left - 44 + whole.width / 2
    }px;top:${whole.top - hostBox.top}px`;
    host.append(control);
    // The page is laid out anew: the map is drawn for its frame again.
    host.style.height = `${hostBox.height - 1}px`;
    await expect.poll(() => reached(atEdge), { timeout: 30_000 }).toBe(false);
    const halfway = atEdge.getBoundingClientRect();
    expect(document.elementFromPoint(halfway.left + 2, halfway.top + halfway.height / 2)).toBe(
      control,
    );
    control.remove();
    host.style.height = `${hostBox.height}px`;
    await expect.poll(() => reached(atEdge), { timeout: 30_000 }).toBe(true);

    // The area again, with a sheet over the bottom of the frame: what is shown is fitted above it,
    // the stop at the edge with it, and the stop far to the south stands in the frame, under the sheet.
    const sheet = 300;
    root?.render(
      view({ language: 'en', routes: [chosen, cut], onStopPress, padding: { bottom: sheet } }),
    );
    const within = frame.getBoundingClientRect();
    await expect
      .poll(
        () => {
          const under = farSouth.getBoundingClientRect();
          return under.top > within.bottom - sheet && under.bottom < within.bottom;
        },
        { timeout: 30_000 },
      )
      .toBe(true);
    await map.settled();
    expect(reached(farSouth)).toBe(false);
    expect(reached(atEdge)).toBe(true);
    await picture('cut');
    expect(errors).toEqual([]);
  });

  it('reaches no stop while the camera moves, nor while the stops stand arranged for another zoom', async () => {
    const onStopPress = vi.fn();
    const { map, frame } = await show({ language: 'en', routes: [chosen], onStopPress });
    const stops = () => [...frame.querySelectorAll<HTMLElement>('[data-testid="map-stop"]')];
    const reached = (element: HTMLElement) => element.closest('[inert]') === null;
    await expect
      .poll(() => stops().length === 3 && stops().every(reached), { timeout: 30_000 })
      .toBe(true);

    // The map is asked to show the area and as much around it: the camera glides out, and the
    // stops stand where the zoom it left put them until it stops — out of reach meanwhile.
    const around: MapBounds = [
      WEST - (EAST - WEST),
      SOUTH - (NORTH - SOUTH),
      EAST + (EAST - WEST),
      NORTH + (NORTH - SOUTH),
    ];
    root?.render(view({ language: 'en', routes: [chosen], onStopPress, bounds: around }));
    await expect
      .poll(() => stops().every((stop) => !reached(stop)), { timeout: 5_000, interval: 5 })
      .toBe(true);
    await map.settled();
    await expect.poll(() => stops().every(reached), { timeout: 30_000 }).toBe(true);

    // Said to stand arranged for another zoom than the one in sight, none is reached; arranged
    // anew — what the Route is drawn with changes —, each is reached again.
    map.arrangedFor(-1);
    expect(stops().some(reached)).toBe(false);
    root?.render(view({ language: 'en', routes: [chosen], onStopPress, bounds: around }));
    await expect.poll(() => stops().every(reached), { timeout: 30_000 }).toBe(true);
    const results = await axe.run(frame, {
      runOnly: { type: 'rule', values: ['target-size'] },
      resultTypes: ['violations'],
    });
    expect(results.violations).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('draws the streets of a small city in the strip of map over a form on a phone, and again when the map takes the screen', async () => {
    // A city a kilometre or so across in the frame of a phone: the inner half
    // of the test area, or a published city named by the settings of the run.
    const city: MapBounds =
      CITY_BOUNDS === undefined
        ? [...at(0.25, 0.25), ...at(0.75, 0.75)]
        : (CITY_BOUNDS.split(',').map(Number) as unknown as MapBounds);
    const [west, south, east, north] = city;
    const streets = ['street-major', 'street-mid', 'street-minor', 'street-path'];
    /** How many points of the frame the city is high, and whether all of it is in the frame. */
    const cityIn = (map: WebMap, frame: HTMLElement) => {
      const [low, high] = [map.placeOf([west, south]), map.placeOf([east, north])];
      return {
        high: low.y - high.y,
        whole:
          low.x >= 0 && high.x <= frame.clientWidth && high.y >= 0 && low.y <= frame.clientHeight,
      };
    };

    // The form is up: the map is a strip above it.
    const { map, frame } = await show({
      language: 'en',
      bounds: city,
      ...(CITY_ARCHIVE === undefined ? {} : { archive: CITY_ARCHIVE }),
      bare: true,
      size: { width: 390, height: 150 },
    });
    if (host === undefined) throw new Error('No page.');
    const strip = cityIn(map, frame);
    expect(strip.whole).toBe(true);
    // The city has most of the strip — not a corner of it, where its streets are too fine to see.
    expect(strip.high).toBeGreaterThan(150 / 2);
    const inStrip = map.drawn(streets).length;
    expect(inStrip).toBeGreaterThan(4);
    await picture('strip');

    // A point is to be picked: the form goes down and the map takes the screen.
    host.style.height = '560px';
    await redrawnAt(map, frame, 390, 560);
    const tall = cityIn(map, frame);
    expect(tall.whole).toBe(true);
    expect(tall.high).toBeGreaterThan(strip.high);
    expect(map.drawn(streets).length).toBeGreaterThanOrEqual(inStrip);
    expect(map.names('street-names').length).toBeGreaterThan(0);
    await picture('pick');
    expect(errors).toEqual([]);
  });

  it('says on its element when the streets are on the screen, for a map that learns its archive after it has started', async () => {
    const streets = ['street-major', 'street-mid', 'street-minor', 'street-path'];
    // The frame of a phone, and a map that knows where to look and not yet what to draw.
    const { map, frame } = await show({
      language: 'en',
      archive: null,
      bare: true,
      size: { width: 390, height: 560 },
    });
    // It is drawn — the ground — and says that it has no base map.
    expect(frame.getAttribute(DRAWN_ATTRIBUTE)).toBe('true');
    expect(frame.getAttribute(BASE_ATTRIBUTE)).toBe('false');
    expect(map.drawn(streets)).toHaveLength(0);

    // The address of the archive arrives.
    root?.render(view({ language: 'en', bare: true }));
    await expect.poll(() => frame.getAttribute(BASE_ATTRIBUTE), { timeout: 30_000 }).toBe('true');
    // From that moment it does not say "drawn" until the streets are.
    expect(frame.getAttribute(DRAWN_ATTRIBUTE)).toBe('false');
    await expect
      .poll(() => host?.querySelector(`[${BASE_ATTRIBUTE}="true"][${DRAWN_ATTRIBUTE}="true"]`), {
        timeout: 30_000,
      })
      .not.toBeNull();
    // Read at once, with no further wait: what the two say together is true.
    expect(map.drawn(streets).length).toBeGreaterThan(0);

    // A style that changes nothing on the screen — the same map, given again —
    // is taken as any other: "not drawn" for the moment it is being taken, and
    // then "drawn" again, never left at "not drawn".
    const said: (string | null)[] = [];
    const listening = new MutationObserver(() => {
      said.push(frame.getAttribute(DRAWN_ATTRIBUTE));
    });
    listening.observe(frame, { attributes: true, attributeFilter: [DRAWN_ATTRIBUTE] });
    root?.render(view({ language: 'en', bare: true }));
    await expect.poll(() => said.includes('false'), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => said.at(-1), { timeout: 30_000 }).toBe('true');
    listening.disconnect();
    expect(errors).toEqual([]);
  });
});

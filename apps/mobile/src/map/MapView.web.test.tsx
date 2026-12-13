// @vitest-environment jsdom
import { translate } from '@promenade/i18n';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import area from '../../scripts/map-test-area/fixture/test-area.json';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { ThemeProvider } from '../ui/theme/theme';
import { MapView, type MapRoute, type MapViewProps } from './index';
import { BASEMAP_SOURCE, ROUTE_SOURCE, type MapStyle } from './map-style';
import type { RouteCollection } from './route-data';
import { TestAreaScreen } from './TestAreaScreen';
import type { MapCovered, WebMapOptions } from './web-engine';

/**
 * The map of the web with a double in place of the renderer: what the
 * component asks of MapLibre GL JS, and when. That the renderer draws what it
 * is asked is the business of `map.browser.test.tsx`, in a real browser.
 */
interface EngineDouble {
  readonly options: WebMapOptions;
  readonly styles: MapStyle[];
  readonly shown: { bounds: readonly number[]; glide: boolean }[];
  readonly covered: { covered: MapCovered; glide: boolean }[];
  readonly labels: string[];
  /** What the renderer was told of picking, each time: the keys, or `null` while no point is picked. */
  readonly picking: (string | null)[];
  /** Where each mark stands, by its element. */
  readonly standing: Map<HTMLElement, readonly number[]>;
  /** How far from its place each mark was last moved on the screen. */
  readonly offsets: Map<HTMLElement, readonly number[]>;
  /** What the renderer was told, in order: each move of a mark, and each zoom the marks were arranged for. */
  readonly told: string[];
  removed: boolean;
}
const engines: EngineDouble[] = [];
/**
 * Run while the renderer is being started, before the component hears that
 * it has: where a screen changes its mind at the worst moment.
 */
const meanwhile: { run: (() => void) | null } = { run: null };

vi.mock('./web-engine', () => ({
  WebMap: class {
    private readonly double: EngineDouble;
    constructor(options: WebMapOptions) {
      this.double = {
        options,
        styles: [],
        shown: [],
        covered: [],
        labels: [],
        picking: [],
        standing: new Map(),
        offsets: new Map(),
        told: [],
        removed: false,
      };
      engines.push(this.double);
      meanwhile.run?.();
    }
    setStyle(style: MapStyle) {
      this.double.styles.push(style);
    }
    show(bounds: readonly number[], glide: boolean) {
      this.double.shown.push({ bounds, glide });
    }
    setCovered(covered: MapCovered, glide: boolean) {
      this.double.covered.push({ covered, glide });
    }
    setLabel(label: string) {
      this.double.labels.push(label);
    }
    setPicking(keys: string | null) {
      this.double.picking.push(keys);
    }
    stand(element: HTMLElement, position: readonly number[]) {
      // MapLibre holds the element on the map; here the page does.
      document.body.append(element);
      this.double.standing.set(element, position);
      return {
        moveTo: (next: readonly number[]) => this.double.standing.set(element, next),
        offsetBy: (offset: readonly number[]) => {
          this.double.offsets.set(element, offset);
          this.double.told.push(`offset ${offset.join(',')}`);
        },
        remove: () => {
          this.double.standing.delete(element);
          this.double.offsets.delete(element);
          element.remove();
        },
      };
    }
    arrangedFor(zoom: number | null) {
      this.double.told.push(`arranged for ${String(zoom)}`);
    }
    remove() {
      this.double.removed = true;
    }
  },
}));

const SOURCE = {
  archiveUrl: 'https://bucket.example/maps/0f3a.pmtiles',
  attribution: 'Drawn for a test',
};
const first: MapRoute = {
  id: 'first',
  emphasis: 'chosen',
  legLines: [
    [
      [2.001, 1.001],
      [2.002, 1.002],
    ],
  ],
  stops: [
    { id: 'gate', order: 1, position: [2.002, 1.002], kind: 'place', label: 'The Gate' },
    { id: 'tea', order: 2, position: [2.004, 1.003], kind: 'break', label: 'Tea Room' },
  ],
};
const second: MapRoute = {
  id: 'second',
  emphasis: 'other',
  legLines: [
    [
      [2.001, 1.001],
      [2.003, 1.004],
    ],
  ],
  stops: [{ id: 'mill', order: 1, position: [2.003, 1.004], kind: 'place', label: 'The Mill' }],
};

/** Places beside the first Route that can be chosen: one of them is. */
const choices: MapRoute = {
  id: 'choices',
  emphasis: 'choices',
  legLines: [],
  stops: [
    {
      id: 'pond',
      order: 1,
      position: [2.006, 1.006],
      kind: 'place',
      state: 'next',
      sign: 'park',
      label: 'The Pond',
    },
    {
      id: 'well',
      order: 2,
      position: [2.008, 1.002],
      kind: 'place',
      state: 'current',
      sign: 'check',
      label: 'The Well',
    },
  ],
};

const props = (over: Partial<MapViewProps> = {}): MapViewProps => ({
  source: SOURCE,
  language: 'ru',
  bounds: [2, 1.001, 2.012, 1.011],
  accessibilityLabel: 'The map of the options',
  ...over,
});

const inEnglish = ({ children }: { readonly children: ReactNode }) => (
  <ThemeProvider scheme="light">
    <LocaleProvider locale="en">{children}</LocaleProvider>
  </ThemeProvider>
);

/** The map on the page, once the renderer has been loaded and started. */
async function started(view: ReactNode) {
  const rendered = render(view, { wrapper: inEnglish });
  await waitFor(() => {
    expect(engines).toHaveLength(1);
  });
  const [engine] = engines;
  if (engine === undefined) throw new Error('No map was started.');
  // The state of the component follows the start of the map.
  await act(() => Promise.resolve());
  return { ...rendered, engine };
}

const lastStyle = (engine: EngineDouble) => engine.styles.at(-1) ?? engine.options.style;
const routeOf = (style: MapStyle) =>
  (style.sources[ROUTE_SOURCE] as { data: RouteCollection }).data;

beforeEach(() => {
  engines.length = 0;
  meanwhile.run = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the map of the web in a browser that cannot draw it', () => {
  it('shows its frame, says that it cannot be drawn, and loads no renderer', async () => {
    render(<MapView {...props()} />, { wrapper: inEnglish });
    await act(() => Promise.resolve());

    expect(screen.getByRole('group', { name: 'The map of the options' })).toBeDefined();
    expect(screen.getByText(translate('en', 'map.unavailable'))).toBeDefined();
    expect(screen.getByText('Drawn for a test')).toBeDefined();
    expect(engines).toEqual([]);
  });
});

describe('the map of the web', () => {
  beforeEach(() => {
    // The mark of a browser that draws: jsdom has no WebGL of its own.
    vi.stubGlobal('WebGL2RenderingContext', function WebGL2RenderingContext() {
      // Only its presence is read.
    });
  });

  it('starts on what it is asked to show, with the archive of the city and the names in the language of the person', async () => {
    const { engine } = await started(<MapView {...props()} />);

    expect(engine.options.bounds).toEqual([2, 1.001, 2.012, 1.011]);
    expect(engine.options.label).toBe('The map of the options');
    expect(engine.options.style.sources[BASEMAP_SOURCE]).toEqual({
      type: 'vector',
      url: `pmtiles://${SOURCE.archiveUrl}`,
    });
    const names = engine.options.style.layers.find((layer) => layer.id === 'street-names');
    expect(names?.layout?.['text-field']).toEqual([
      'coalesce',
      ['get', 'name:ru'],
      ['get', 'name'],
    ]);
    expect(screen.queryByText(translate('en', 'map.unavailable'))).toBeNull();
    // Nothing glides to where the map already is.
    expect(engine.shown).toEqual([]);
  });

  it('keeps who the data is by in sight, in the words that came with the source', async () => {
    const { rerender } = await started(<MapView {...props()} />);

    expect(screen.getByText('Drawn for a test')).toBeDefined();

    rerender(
      <MapView {...props({ source: { ...SOURCE, attribution: '© Whoever drew the tiles' } })} />,
    );
    expect(screen.getByText('© Whoever drew the tiles')).toBeDefined();
  });

  it('shows the ground alone, and credits nobody, while the address of the archive is not known', async () => {
    const { engine } = await started(<MapView {...props({ source: null })} />);

    expect(engine.options.style.sources[BASEMAP_SOURCE]).toBeUndefined();
    expect(screen.queryByTestId('map-attribution')).toBeNull();
  });

  it('draws the line of every leg and stands the stops in order, each named for a screen reader', async () => {
    const { engine } = await started(
      <MapView {...props({ routes: [first, second], start: [2.001, 1.001] })} />,
    );

    expect(routeOf(lastStyle(engine)).features.map((feature) => feature.properties.part)).toEqual([
      'other',
      'ahead',
    ]);
    // The stops, then the start: a mark of its own, standing over them.
    expect([...engine.standing.values()]).toEqual([
      [2.003, 1.004],
      [2.002, 1.002],
      [2.004, 1.003],
      [2.001, 1.001],
    ]);
    const stops = screen.getAllByTestId('map-stop');
    expect(stops.map((stop) => stop.getAttribute('aria-label'))).toEqual([
      translate('en', 'map.stop', { order: 1, name: 'The Gate' }),
      translate('en', 'map.stop', { order: 2, name: 'Tea Room' }),
    ]);
    expect(stops.map((stop) => stop.textContent)).toEqual(['1', '2']);
    // A stop of the option only offered beside it is a faint picture that a screen reader does not hear.
    const faint = screen.getAllByTestId('map-stop-faint');
    expect(faint.map((stop) => [stop.getAttribute('aria-hidden'), stop.textContent])).toEqual([
      ['true', '1'],
    ]);
    expect(screen.getByTestId('map-terminus').getAttribute('aria-label')).toBe(
      translate('en', 'map.terminus.start'),
    );
  });

  it('tells the screen which stop of which Route was pressed', async () => {
    const onStopPress = vi.fn();
    await started(<MapView {...props({ routes: [first, second], onStopPress })} />);

    fireEvent.click(
      screen.getByRole('button', {
        name: translate('en', 'map.stop', { order: 2, name: 'Tea Room' }),
      }),
    );
    // The stops of an option only offered beside the chosen one are not there to press.
    expect(
      screen.queryByRole('button', {
        name: translate('en', 'map.stop', { order: 1, name: 'The Mill' }),
      }),
    ).toBeNull();

    expect(onStopPress.mock.calls).toEqual([['first', 'tea']]);
  });

  it('stands the Places that can be chosen with their sign and no number, named for a screen reader, and takes a press on them', async () => {
    const onStopPress = vi.fn();
    await started(<MapView {...props({ routes: [first, choices], onStopPress })} />);

    const pond = screen.getByRole('button', { name: 'The Pond' });
    const well = screen.getByRole('button', {
      name: translate('en', 'map.chosen', { name: 'The Well' }),
    });
    // No number: a number on the map is a stop's.
    expect([pond.textContent, well.textContent]).toEqual(['', '']);
    expect(screen.getAllByTestId('map-stop').map((stop) => stop.textContent)).toEqual([
      '',
      '',
      '1',
      '2',
    ]);
    fireEvent.click(pond);
    expect(onStopPress.mock.calls).toEqual([['choices', 'pond']]);
  });

  it('tells the screen the point picked on the map, to whoever listens now', async () => {
    const before = vi.fn();
    const after = vi.fn();
    const { engine, rerender } = await started(<MapView {...props({ onPick: before })} />);

    rerender(<MapView {...props({ onPick: after })} />);
    engine.options.onPick([2.005, 1.006]);

    expect(before).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledWith([2.005, 1.006]);
  });

  it('tells the renderer the keys while a point is picked, and that none is once it is not', async () => {
    const keys = translate('en', 'map.pick.start');
    const { engine, rerender } = await started(
      <MapView {...props({ onPick: vi.fn(), pickKeys: keys })} />,
    );
    expect(engine.picking.at(-1)).toBe(keys);

    rerender(<MapView {...props()} />);
    expect(engine.picking.at(-1)).toBeNull();
  });

  it('draws the ring of focus and, while a point is picked, the square with the keys, while the map has the focus of a keyboard', async () => {
    const keys = translate('en', 'map.pick.start');
    const { engine, rerender } = await started(
      <MapView {...props({ onPick: vi.fn(), pickKeys: keys })} />,
    );
    expect(screen.queryByTestId('map-key-focus')).toBeNull();

    act(() => {
      engine.options.onKeyFocus(true);
    });
    expect(screen.getByTestId('map-key-focus').textContent).toBe(keys);

    rerender(<MapView {...props()} />);
    expect(screen.getByTestId('map-key-focus').textContent).toBe('');

    act(() => {
      engine.options.onKeyFocus(false);
    });
    expect(screen.queryByTestId('map-key-focus')).toBeNull();
  });

  it('stands the person on the map and moves the dot with them', async () => {
    const { engine, rerender } = await started(<MapView {...props({ me: [2.0015, 1.0012] })} />);

    expect(screen.getByRole('img', { name: translate('en', 'map.me') })).toBeDefined();
    expect([...engine.standing.values()]).toEqual([[2.0015, 1.0012]]);

    rerender(<MapView {...props({ me: [2.0016, 1.0013] })} />);
    expect([...engine.standing.values()]).toEqual([[2.0016, 1.0013]]);

    rerender(<MapView {...props({ me: null })} />);
    expect(engine.standing.size).toBe(0);
  });

  it('redraws with the same map when the Route, the language or the archive changes', async () => {
    const { engine, rerender } = await started(<MapView {...props({ routes: [first] })} />);

    rerender(<MapView {...props({ routes: [second], language: 'en' })} />);

    expect(engines).toHaveLength(1);
    const style = lastStyle(engine);
    expect(routeOf(style).features.map((feature) => feature.properties.route)).toEqual(['second']);
    expect(
      style.layers.find((layer) => layer.id === 'street-names')?.layout?.['text-field'],
    ).toEqual(['coalesce', ['get', 'name:en'], ['get', 'name']]);
  });

  it('glides to what it is asked to show next, and only when that changes', async () => {
    const { engine, rerender } = await started(<MapView {...props()} />);

    // The same bounds in another array: nothing moved.
    rerender(<MapView {...props({ bounds: [2, 1.001, 2.012, 1.011] })} />);
    expect(engine.shown).toEqual([]);

    rerender(<MapView {...props({ bounds: [2.001, 1.001, 2.004, 1.003] })} />);
    expect(engine.shown).toEqual([{ bounds: [2.001, 1.001, 2.004, 1.003], glide: true }]);
  });

  it('follows the name a screen gives it', async () => {
    const { engine, rerender } = await started(<MapView {...props()} />);

    rerender(<MapView {...props({ accessibilityLabel: 'The map of the request' })} />);

    expect(engine.labels.at(-1)).toBe('The map of the request');
    expect(screen.getByRole('group', { name: 'The map of the request' })).toBeDefined();
  });

  it('gives the renderer back when the screen goes', async () => {
    const { engine, unmount } = await started(<MapView {...props({ routes: [first] })} />);

    unmount();

    expect(engine.removed).toBe(true);
    expect(engine.standing.size).toBe(0);
  });
});

describe('the map of the web, asked to show something while it is being started', () => {
  beforeEach(() => {
    vi.stubGlobal('WebGL2RenderingContext', function WebGL2RenderingContext() {
      // Only its presence is read.
    });
  });

  const TOWN = [2, 1.001, 2.012, 1.011] as const;
  const ROUTE = [2.001, 1.001, 2.004, 1.003] as const;
  const STOP = [2.002, 1.002, 2.002, 1.002] as const;

  /** What the map shows in the end: what it was started at, or what it was last asked to show. */
  const showing = (engine: EngineDouble) => engine.shown.at(-1)?.bounds ?? engine.options.bounds;

  it('shows bounds that arrive after it was started with none and before the component hears of the start', async () => {
    const rendered = render(<MapView {...props({ bounds: null })} />, { wrapper: inEnglish });
    meanwhile.run = () => {
      rendered.rerender(<MapView {...props({ bounds: TOWN })} />);
    };
    await waitFor(() => {
      expect(engines).toHaveLength(1);
    });
    await act(() => Promise.resolve());
    const [engine] = engines;
    if (engine === undefined) throw new Error('No map was started.');

    expect(engine.options.bounds).toBeNull();
    // It is simply there: a map that showed nothing has nowhere to glide from.
    expect(engine.shown).toEqual([{ bounds: TOWN, glide: false }]);
  });

  it('shows bounds that change in that same moment', async () => {
    const rendered = render(<MapView {...props({ bounds: TOWN })} />, { wrapper: inEnglish });
    meanwhile.run = () => {
      rendered.rerender(<MapView {...props({ bounds: ROUTE })} />);
    };
    await waitFor(() => {
      expect(engines).toHaveLength(1);
    });
    await act(() => Promise.resolve());
    const [engine] = engines;
    if (engine === undefined) throw new Error('No map was started.');

    expect(engine.options.bounds).toEqual(TOWN);
    expect(showing(engine)).toEqual(ROUTE);
  });

  it('ends at the last of bounds that change twice in that moment, and twice right after it', async () => {
    const rendered = render(<MapView {...props({ bounds: null })} />, { wrapper: inEnglish });
    meanwhile.run = () => {
      rendered.rerender(<MapView {...props({ bounds: TOWN })} />);
      rendered.rerender(<MapView {...props({ bounds: ROUTE })} />);
    };
    await waitFor(() => {
      expect(engines).toHaveLength(1);
    });
    await act(() => Promise.resolve());
    const [engine] = engines;
    if (engine === undefined) throw new Error('No map was started.');
    expect(showing(engine)).toEqual(ROUTE);

    rendered.rerender(<MapView {...props({ bounds: STOP })} />);
    rendered.rerender(<MapView {...props({ bounds: TOWN })} />);
    expect(showing(engine)).toEqual(TOWN);
    expect(engine.shown.map((asked) => asked.bounds)).toEqual([ROUTE, STOP, TOWN]);
  });

  it('shows bounds that arrive while the renderer is still being loaded, from the start', async () => {
    const rendered = render(<MapView {...props({ bounds: null })} />, { wrapper: inEnglish });
    rendered.rerender(<MapView {...props({ bounds: TOWN })} />);
    await waitFor(() => {
      expect(engines).toHaveLength(1);
    });
    await act(() => Promise.resolve());

    expect(engines[0]?.options.bounds).toEqual(TOWN);
    expect(engines[0]?.shown).toEqual([]);
  });

  it('shows the first bounds of a map that was started with none', async () => {
    const { engine, rerender } = await started(<MapView {...props({ bounds: null })} />);
    expect(engine.shown).toEqual([]);

    rerender(<MapView {...props({ bounds: TOWN })} />);
    expect(engine.shown).toEqual([{ bounds: TOWN, glide: false }]);

    rerender(<MapView {...props({ bounds: ROUTE })} />);
    expect(engine.shown.at(-1)).toEqual({ bounds: ROUTE, glide: true });
  });
});

describe('the map of the web under a sheet or a bar', () => {
  beforeEach(() => {
    vi.stubGlobal('WebGL2RenderingContext', function WebGL2RenderingContext() {
      // Only its presence is read.
    });
  });

  it('is started knowing which parts of its frame are covered, and nothing covered when a screen says nothing', async () => {
    const { engine } = await started(<MapView {...props({ padding: { bottom: 220, top: 56 } })} />);
    expect(engine.options.covered).toEqual({ top: 56, right: 0, bottom: 220, left: 0 });
    cleanup();
    engines.length = 0;

    const bare = await started(<MapView {...props()} />);
    expect(bare.engine.options.covered).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('tells the renderer when what covers it changes, and not when only the object does', async () => {
    const { engine, rerender } = await started(
      <MapView {...props({ padding: { bottom: 220 } })} />,
    );
    const told = engine.covered.length;

    rerender(<MapView {...props({ padding: { bottom: 220 } })} />);
    expect(engine.covered).toHaveLength(told);

    rerender(<MapView {...props({ padding: { bottom: 400 } })} />);
    expect(engine.covered.at(-1)).toEqual({
      covered: { top: 0, right: 0, bottom: 400, left: 0 },
      glide: true,
    });
  });

  it('stands who the data is by above the covered bottom and clear of a covered side', async () => {
    const { rerender } = await started(<MapView {...props()} />);
    const bare = screen.getByTestId('map-attribution');
    const [bottom, right] = [parseFloat(bare.style.bottom), parseFloat(bare.style.right)];

    rerender(<MapView {...props({ padding: { bottom: 220, right: 16 } })} />);
    const raised = screen.getByTestId('map-attribution');
    expect(parseFloat(raised.style.bottom)).toBe(bottom + 220);
    expect(parseFloat(raised.style.right)).toBe(right + 16);
  });
});

describe('stops of the web map that stand a few metres apart', () => {
  beforeEach(() => {
    vi.stubGlobal('WebGL2RenderingContext', function WebGL2RenderingContext() {
      // Only its presence is read.
    });
  });

  /** Two stops four metres apart, and one far from both. */
  const crowded: MapRoute = {
    ...first,
    stops: [
      { id: 'cafe', order: 1, position: [2.002, 1.002], kind: 'break', label: 'The Café' },
      { id: 'hall', order: 2, position: [2.002036, 1.002], kind: 'place', label: 'The Hall' },
      { id: 'mill', order: 3, position: [2.006, 1.004], kind: 'place', label: 'The Mill' },
    ],
  };
  const sideOf = (stop: HTMLElement) => parseFloat(stop.style.width || stop.style.minWidth);

  it('moves them apart on the screen once the zoom of the map is known, and leaves a lone stop alone', async () => {
    const { engine } = await started(
      <MapView {...props({ routes: [crowded], onStopPress: () => undefined })} />,
    );
    act(() => {
      engine.options.onZoom(16);
    });

    const [cafe, hall, mill] = [...engine.offsets.values()];
    expect(cafe?.[0]).toBeLessThan(0);
    expect(hall?.[0]).toBeGreaterThan(0);
    expect(mill).toEqual([0, 0]);
    // Where they truly are is not touched: the line runs there.
    expect([...engine.standing.values()]).toEqual(crowded.stops.map((stop) => stop.position));
  });

  it('tells the renderer which zoom the marks are arranged for, once each stands where that arrangement puts it', async () => {
    const { engine } = await started(
      <MapView {...props({ routes: [crowded], onStopPress: () => undefined })} />,
    );
    act(() => {
      engine.options.onZoom(16);
    });
    const told = engine.told.slice(engine.told.lastIndexOf('arranged for null') + 1);
    // The moves of the café and the hall, then the zoom they hold for: no mark is reached before.
    expect(told.filter((one) => one.startsWith('offset')).length).toBeGreaterThanOrEqual(2);
    expect(told.at(-1)).toBe('arranged for 16');
    expect(told.indexOf('arranged for 16')).toBe(told.length - 1);

    act(() => {
      engine.options.onZoom(17.02);
    });
    // The arrangement is made for the zoom to a sixteenth, and told for that.
    expect(engine.told.at(-1)).toBe('arranged for 17');
  });

  it('gives each a target of its own, as large as there is room for and never under 24 points', async () => {
    const { engine } = await started(
      <MapView {...props({ routes: [crowded], onStopPress: () => undefined })} />,
    );
    act(() => {
      engine.options.onZoom(16);
    });

    const [cafe, hall, mill] = screen.getAllByTestId('map-stop');
    if (cafe === undefined || hall === undefined || mill === undefined) {
      throw new Error('A stop is missing.');
    }
    expect(sideOf(cafe)).toBe(24);
    expect(sideOf(hall)).toBe(24);
    expect(sideOf(mill)).toBe(44);
    // Every one is still a button with its name, in the order of the Route.
    expect(screen.getAllByRole('button').map((stop) => stop.getAttribute('aria-label'))).toEqual([
      translate('en', 'map.stop', { order: 1, name: 'The Café' }),
      translate('en', 'map.stop', { order: 2, name: 'The Hall' }),
      translate('en', 'map.stop', { order: 3, name: 'The Mill' }),
    ]);
  });

  it('lets them back to their places as the map comes closer', async () => {
    const { engine } = await started(
      <MapView {...props({ routes: [crowded], onStopPress: () => undefined })} />,
    );
    act(() => {
      engine.options.onZoom(16);
    });
    act(() => {
      engine.options.onZoom(21);
    });

    expect([...engine.offsets.values()]).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    expect(screen.getAllByTestId('map-stop').map(sideOf)).toEqual([44, 44, 44]);
  });
});

describe('the screen of the test area, which the recorded check of the map opens', () => {
  beforeEach(() => {
    vi.stubGlobal('WebGL2RenderingContext', function WebGL2RenderingContext() {
      // Only its presence is read.
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('draws the fixture from the bucket the build was told of, with a Route of three stops over it', async () => {
    vi.stubEnv('EXPO_PUBLIC_MAP_TEST_ARCHIVE', 'http://bucket.example/map-test-area/cut.pmtiles');

    const { engine } = await started(<TestAreaScreen />);

    expect(engine.options.bounds).toEqual(area.bounds);
    expect(engine.options.style.sources[BASEMAP_SOURCE]).toEqual({
      type: 'vector',
      url: 'pmtiles://http://bucket.example/map-test-area/cut.pmtiles',
    });
    expect(screen.getByText(area.attribution)).toBeDefined();
    expect(screen.getAllByTestId('map-stop').map((stop) => stop.textContent)).toEqual([
      '1',
      '2',
      '3',
    ]);
    // The names follow the language of the interface.
    const names = engine.options.style.layers.find((layer) => layer.id === 'street-names');
    expect(names?.layout?.['text-field']).toEqual([
      'coalesce',
      ['get', 'name:en'],
      ['get', 'name'],
    ]);
  });

  it('shows the ground alone in a build that was told of no bucket', async () => {
    vi.stubEnv('EXPO_PUBLIC_MAP_TEST_ARCHIVE', '');

    const { engine } = await started(<TestAreaScreen />);

    expect(engine.options.style.sources[BASEMAP_SOURCE]).toBeUndefined();
    expect(screen.queryByTestId('map-attribution')).toBeNull();
  });
});

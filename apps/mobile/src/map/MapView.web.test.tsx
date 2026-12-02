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
import type { WebMapOptions } from './web-engine';

/**
 * The map of the web with a double in place of the renderer: what the
 * component asks of MapLibre GL JS, and when. That the renderer draws what it
 * is asked is the business of `map.browser.test.tsx`, in a real browser.
 */
interface EngineDouble {
  readonly options: WebMapOptions;
  readonly styles: MapStyle[];
  readonly shown: { bounds: readonly number[]; glide: boolean }[];
  readonly labels: string[];
  readonly standing: Map<HTMLElement, readonly number[]>;
  removed: boolean;
}
const engines: EngineDouble[] = [];

vi.mock('./web-engine', () => ({
  WebMap: class {
    private readonly double: EngineDouble;
    constructor(options: WebMapOptions) {
      this.double = {
        options,
        styles: [],
        shown: [],
        labels: [],
        standing: new Map(),
        removed: false,
      };
      engines.push(this.double);
    }
    setStyle(style: MapStyle) {
      this.double.styles.push(style);
    }
    show(bounds: readonly number[], glide: boolean) {
      this.double.shown.push({ bounds, glide });
    }
    setLabel(label: string) {
      this.double.labels.push(label);
    }
    stand(element: HTMLElement, position: readonly number[]) {
      // MapLibre holds the element on the map; here the page does.
      document.body.append(element);
      this.double.standing.set(element, position);
      return {
        moveTo: (next: readonly number[]) => this.double.standing.set(element, next),
        remove: () => {
          this.double.standing.delete(element);
          element.remove();
        },
      };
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
      'terminus',
    ]);
    expect([...engine.standing.values()]).toEqual([
      [2.003, 1.004],
      [2.002, 1.002],
      [2.004, 1.003],
    ]);
    const stops = screen.getAllByTestId('map-stop');
    expect(stops.map((stop) => stop.getAttribute('aria-label'))).toEqual([
      translate('en', 'map.stop', { order: 1, name: 'The Mill' }),
      translate('en', 'map.stop', { order: 1, name: 'The Gate' }),
      translate('en', 'map.stop', { order: 2, name: 'Tea Room' }),
    ]);
    expect(stops.map((stop) => stop.textContent)).toEqual(['1', '1', '2']);
  });

  it('tells the screen which stop of which Route was pressed', async () => {
    const onStopPress = vi.fn();
    await started(<MapView {...props({ routes: [first, second], onStopPress })} />);

    fireEvent.click(
      screen.getByRole('button', {
        name: translate('en', 'map.stop', { order: 2, name: 'Tea Room' }),
      }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: translate('en', 'map.stop', { order: 1, name: 'The Mill' }),
      }),
    );

    expect(onStopPress.mock.calls).toEqual([
      ['first', 'tea'],
      ['second', 'mill'],
    ]);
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

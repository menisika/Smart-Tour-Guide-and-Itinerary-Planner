// @vitest-environment jsdom
import { translate } from '@promenade/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '../i18n/LocaleProvider';
import { ThemeProvider } from '../ui/theme/theme';
import { PHONE_MAP_FILES } from './map-files';
import { BASEMAP_SOURCE, ROUTE_SOURCE, type MapStyle } from './map-style';
import type { MapRoute, MapViewProps } from './map-view.types';
// The phone's half, by its own name: the tests resolve a bare name to the web's.
import { MapView } from './MapView.tsx';
import type { RouteCollection } from './route-data';

/**
 * The map of the phone with doubles in place of MapLibre Native's
 * components: what the component hands them. Each double keeps the properties
 * it was last given and renders its children, so that the marks — which are
 * ours — are really drawn. What the phone then draws is seen on a phone: the
 * recorded check of the step.
 */
type Given = Record<string, unknown>;
// Made before the doubles are: a mock is set up ahead of everything else in the file.
const given = vi.hoisted(() => ({
  map: [] as Given[],
  camera: [] as Given[],
  source: [] as Given[],
  layers: [] as Given[],
  markers: [] as Given[],
}));

vi.mock('@maplibre/maplibre-react-native', () => {
  const keeping =
    (list: Given[], name: string) =>
    ({ children, ...rest }: Given & { children?: ReactNode }) => {
      list.push(rest);
      return <div data-double={name}>{children}</div>;
    };
  return {
    Map: keeping(given.map, 'map'),
    Camera: keeping(given.camera, 'camera'),
    GeoJSONSource: keeping(given.source, 'source'),
    Layer: keeping(given.layers, 'layer'),
    Marker: keeping(given.markers, 'marker'),
  };
});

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
  <ThemeProvider scheme="dark">
    <LocaleProvider locale="en">{children}</LocaleProvider>
  </ThemeProvider>
);
const show = (view: ReactNode) => render(view, { wrapper: inEnglish });

const last = (list: Given[]): Given => {
  const one = list.at(-1);
  if (one === undefined) throw new Error('The double was never rendered.');
  return one;
};
const styleGiven = () => last(given.map).mapStyle as MapStyle;

beforeEach(() => {
  for (const list of Object.values(given)) list.length = 0;
});
afterEach(cleanup);

describe('the map of the phone', () => {
  it('reads the archive of the city from the bucket, as the web does, and the glyphs from inside the application', () => {
    show(<MapView {...props()} />);

    const style = styleGiven();
    expect(style.sources[BASEMAP_SOURCE]).toEqual({
      type: 'vector',
      url: `pmtiles://${SOURCE.archiveUrl}`,
    });
    expect(style.glyphs).toBe(PHONE_MAP_FILES.glyphs);
    expect(style.name).toBe('Promenade, dark');
    expect(last(given.map).accessibilityLabel).toBe('The map of the options');
  });

  it('names things in the language of the person, and by the local name otherwise', () => {
    show(<MapView {...props({ language: 'en' })} />);

    const names = styleGiven().layers.find((layer) => layer.id === 'street-names');
    expect(names?.layout?.['text-field']).toEqual([
      'coalesce',
      ['get', 'name:en'],
      ['get', 'name'],
    ]);
  });

  it('adds the Route to the running map: its lines under the names of the streets, its marks on top', () => {
    show(<MapView {...props({ routes: [first, second], start: [2.001, 1.001] })} />);

    // The style of the map view holds no Route, so another Route does not load the base map again.
    expect(styleGiven().sources[ROUTE_SOURCE]).toBeUndefined();
    expect(last(given.source).id).toBe(ROUTE_SOURCE);
    const data = last(given.source).data as RouteCollection;
    expect(data.features.map((feature) => feature.properties.part)).toEqual([
      'other',
      'ahead',
      'terminus',
    ]);

    const layers = new Map(given.layers.map((layer) => [layer.id, layer]));
    expect(layers.get('line')?.source).toBe(ROUTE_SOURCE);
    expect(layers.get('line')?.beforeId).toBe('buildings-standing');
    expect(layers.get('line-other')?.beforeId).toBe('buildings-standing');
    expect(layers.get('terminus')?.beforeId).toBeUndefined();
  });

  it('gives the map view the same style when only the Route changes', () => {
    const { rerender } = show(<MapView {...props({ routes: [first] })} />);
    const before = styleGiven();

    rerender(<MapView {...props({ routes: [second] })} />);

    expect(styleGiven()).toBe(before);
    const data = last(given.source).data as RouteCollection;
    expect(data.features.map((feature) => feature.properties.route)).toEqual(['second']);
  });

  it('stands the stops in order, each a target for a finger, named for a screen reader', () => {
    const onStopPress = vi.fn();
    show(<MapView {...props({ routes: [first, second], onStopPress })} />);

    expect(given.markers.map((marker) => [marker.lngLat, marker.accessibilityLabel])).toEqual([
      [[2.003, 1.004], translate('en', 'map.stop', { order: 1, name: 'The Mill' })],
      [[2.002, 1.002], translate('en', 'map.stop', { order: 1, name: 'The Gate' })],
      [[2.004, 1.003], translate('en', 'map.stop', { order: 2, name: 'Tea Room' })],
    ]);
    expect(given.markers.every((marker) => marker.accessibilityRole === 'button')).toBe(true);

    (given.markers[2]?.onPress as () => void)();
    expect(onStopPress).toHaveBeenCalledWith('first', 'tea');
  });

  it('tells the screen the point picked on the map', () => {
    const onPick = vi.fn();
    show(<MapView {...props({ onPick })} />);

    (last(given.map).onPress as (event: unknown) => void)({
      nativeEvent: { lngLat: [2.005, 1.006], point: [10, 20] },
    });

    expect(onPick).toHaveBeenCalledWith([2.005, 1.006]);
  });

  it('starts on what it is asked to show and is told where to look next', () => {
    const { rerender } = show(<MapView {...props()} />);

    expect((last(given.camera).initialViewState as Given).bounds).toEqual([2, 1.001, 2.012, 1.011]);

    rerender(<MapView {...props({ bounds: [2.001, 1.001, 2.004, 1.003] })} />);
    expect(last(given.camera).bounds).toEqual([2.001, 1.001, 2.004, 1.003]);
  });

  it('stands the person on the map', () => {
    show(<MapView {...props({ me: [2.0015, 1.0012] })} />);

    expect(given.markers.map((marker) => marker.lngLat)).toEqual([[2.0015, 1.0012]]);
    expect(screen.getByRole('img', { name: translate('en', 'map.me') })).toBeDefined();
  });

  it('keeps who the data is by in sight, in words, and hides the renderer’s own button for it', () => {
    show(<MapView {...props()} />);

    expect(screen.getByText('Drawn for a test')).toBeDefined();
    expect(last(given.map).attribution).toBe(false);
  });

  it('shows the ground alone while the address of the archive is not known', () => {
    show(<MapView {...props({ source: null, routes: [first] })} />);

    expect(styleGiven().layers.map((layer) => layer.id)).toEqual(['ground']);
    expect(given.layers.every((layer) => layer.beforeId === undefined)).toBe(true);
    expect(screen.queryByTestId('map-attribution')).toBeNull();
  });
});

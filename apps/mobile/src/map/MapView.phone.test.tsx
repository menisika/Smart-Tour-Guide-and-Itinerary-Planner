// @vitest-environment jsdom
import { translate } from '@promenade/i18n';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useImperativeHandle, type ReactNode, type Ref } from 'react';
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
  /** What the camera was told to fit, by the screen itself and not by its properties. */
  fits: [] as { bounds: unknown; options: unknown }[],
}));

vi.mock('@maplibre/maplibre-react-native', () => {
  const keeping =
    (list: Given[], name: string) =>
    ({ children, ...rest }: Given & { children?: ReactNode }) => {
      list.push(rest);
      return <div data-double={name}>{children}</div>;
    };
  /** The camera, which a component may also tell where to look at once. */
  const Camera = ({ ref, ...rest }: Given & { ref?: Ref<unknown> }) => {
    given.camera.push(rest);
    useImperativeHandle(ref, () => ({
      fitBounds: (bounds: unknown, options: unknown) => {
        given.fits.push({ bounds, options });
      },
    }));
    return <div data-double="camera" />;
  };
  return {
    Map: keeping(given.map, 'map'),
    Camera,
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
    // The start is a mark of its own, not a part of the drawing.
    expect(data.features.map((feature) => feature.properties.part)).toEqual(['other', 'ahead']);
    expect(
      given.markers
        .filter((marker) => marker.id === 'terminus-start')
        .map((marker) => [marker.lngLat, marker.anchor, marker.accessibilityLabel]),
    ).toEqual([[[2.001, 1.001], 'left', translate('en', 'map.terminus.start')]]);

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

    // A stop of the option only offered beside the chosen one is a faint picture, hidden from a screen reader.
    expect(given.markers.map((marker) => [marker.lngLat, marker.accessibilityLabel])).toEqual([
      [[2.003, 1.004], undefined],
      [[2.002, 1.002], translate('en', 'map.stop', { order: 1, name: 'The Gate' })],
      [[2.004, 1.003], translate('en', 'map.stop', { order: 2, name: 'Tea Room' })],
    ]);
    expect(given.markers[0]?.importantForAccessibility).toBe('no-hide-descendants');
    expect(given.markers[0]?.onPress).toBeUndefined();
    expect(given.markers.slice(1).every((marker) => marker.accessibilityRole === 'button')).toBe(
      true,
    );

    (given.markers[2]?.onPress as () => void)();
    expect(onStopPress).toHaveBeenCalledWith('first', 'tea');
  });

  it('stands the Places that can be chosen with their sign and no number, named for a screen reader, and takes a press on them', () => {
    const onStopPress = vi.fn();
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
    show(<MapView {...props({ routes: [first, choices], onStopPress })} />);

    // Under the stops of the Route, in full: each is named and pressed.
    expect(given.markers.map((marker) => [marker.id, marker.accessibilityLabel])).toEqual([
      ['choices/pond/1', 'The Pond'],
      ['choices/well/2', translate('en', 'map.chosen', { name: 'The Well' })],
      ['first/gate/1', translate('en', 'map.stop', { order: 1, name: 'The Gate' })],
      ['first/tea/2', translate('en', 'map.stop', { order: 2, name: 'Tea Room' })],
    ]);
    expect(given.markers.slice(0, 2).map((marker) => marker.accessibilityRole)).toEqual([
      'button',
      'button',
    ]);
    // No number: a number on the map is a stop's.
    expect(
      [...document.querySelectorAll('[data-double="marker"]')].map((mark) => mark.textContent),
    ).toEqual(['', '', '1', '2']);
    (given.markers[0]?.onPress as () => void)();
    expect(onStopPress).toHaveBeenCalledWith('choices', 'pond');
  });

  it('tells the screen the point picked on the map', () => {
    const onPick = vi.fn();
    show(<MapView {...props({ onPick })} />);

    (last(given.map).onPress as (event: unknown) => void)({
      nativeEvent: { lngLat: [2.005, 1.006], point: [10, 20] },
    });

    expect(onPick).toHaveBeenCalledWith([2.005, 1.006]);
  });

  it('takes a press on a mark for the mark alone, as the web does, and a press beside it for a point', () => {
    const onPick = vi.fn();
    const onStopPress = vi.fn();
    show(<MapView {...props({ routes: [first, second], onPick, onStopPress })} />);
    act(() => {
      (last(given.map).onRegionDidChange as (event: unknown) => void)({
        nativeEvent: { zoom: 16 },
      });
    });
    const press = (lngLat: readonly [number, number]) => {
      (last(given.map).onPress as (event: unknown) => void)({
        nativeEvent: { lngLat, point: [0, 0] },
      });
    };

    // MapLibre Native tells the map of a press on the marker of the gate too.
    press([2.002, 1.002]);
    expect(onPick).not.toHaveBeenCalled();
    // The faint mark of an option only offered takes no press: the point under it is picked.
    press([2.003, 1.004]);
    // Clear of every mark.
    press([2.01, 1.01]);
    expect(onPick.mock.calls).toEqual([[[2.003, 1.004]], [[2.01, 1.01]]]);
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

  it('shows bounds that arrive after it was put on the screen with none', () => {
    const { rerender } = show(<MapView {...props({ bounds: null })} />);
    expect(last(given.camera).initialViewState).toBeUndefined();
    expect(last(given.camera).bounds).toBeUndefined();

    rerender(<MapView {...props({ bounds: [2.001, 1.001, 2.004, 1.003] })} />);
    expect(last(given.camera).bounds).toEqual([2.001, 1.001, 2.004, 1.003]);

    // And the last of two that follow at once.
    rerender(<MapView {...props({ bounds: [2.002, 1.002, 2.003, 1.003] })} />);
    rerender(<MapView {...props({ bounds: [2, 1.001, 2.012, 1.011] })} />);
    expect(last(given.camera).bounds).toEqual([2, 1.001, 2.012, 1.011]);
  });

  describe('when its frame changes size', () => {
    /** The frame is laid out so: what the system tells a view of its size. */
    const laidOut = (width: number, height: number) => {
      // The web's view keeps the listener of its layout on its element, under this name.
      const frame: HTMLElement & { __reactLayoutHandler?: (event: unknown) => void } =
        screen.getByTestId('map');
      act(() => {
        frame.__reactLayoutHandler?.({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
      });
    };

    it('fits what it shows into the new frame at once, and leaves the first frame to the start of the camera', () => {
      show(<MapView {...props()} />);

      laidOut(390, 180);
      expect(given.fits).toEqual([]);

      laidOut(390, 640);
      expect(given.fits).toHaveLength(1);
      expect(given.fits[0]?.bounds).toEqual([2, 1.001, 2.012, 1.011]);
      expect(given.fits[0]?.options).toMatchObject({
        duration: 0,
        padding: { top: 48, right: 48, bottom: 48, left: 48 },
      });

      // The same size told again moves nothing.
      laidOut(390, 640);
      expect(given.fits).toHaveLength(1);
    });

    it('fits the bounds it is showing now, not those it started with', () => {
      const { rerender } = show(<MapView {...props()} />);
      laidOut(390, 180);
      rerender(<MapView {...props({ bounds: [2.001, 1.001, 2.004, 1.003] })} />);

      laidOut(390, 640);
      expect(given.fits.at(-1)?.bounds).toEqual([2.001, 1.001, 2.004, 1.003]);
    });

    it('spares a small frame the full room around what it shows', () => {
      show(<MapView {...props()} />);

      // The strip over a form: an eighth of its height at the top and at the bottom.
      laidOut(390, 152);
      expect(last(given.camera).padding).toEqual({ top: 19, right: 48, bottom: 19, left: 48 });

      // The map takes the screen: the camera is told at once, with the room of a mark again.
      laidOut(390, 560);
      expect(given.fits.at(-1)?.options).toMatchObject({
        duration: 0,
        padding: { top: 48, right: 48, bottom: 48, left: 48 },
      });
    });

    it('moves nothing while it has nothing to show', () => {
      show(<MapView {...props({ bounds: null })} />);

      laidOut(390, 180);
      laidOut(390, 640);
      expect(given.fits).toEqual([]);
    });
  });

  describe('under a sheet or a bar', () => {
    it('fits what it shows into the part of the frame that is left', () => {
      const { rerender } = show(<MapView {...props({ padding: { bottom: 220, top: 56 } })} />);

      expect(last(given.camera).padding).toEqual({ top: 104, right: 48, bottom: 268, left: 48 });
      expect((last(given.camera).initialViewState as Given).padding).toEqual({
        top: 104,
        right: 48,
        bottom: 268,
        left: 48,
      });

      rerender(<MapView {...props({ padding: { bottom: 400 } })} />);
      expect(last(given.camera).padding).toEqual({ top: 48, right: 48, bottom: 448, left: 48 });
    });

    it('stands who the data is by above the covered bottom', () => {
      const { rerender } = show(<MapView {...props()} />);
      const bare = parseFloat(screen.getByTestId('map-attribution').style.bottom);

      rerender(<MapView {...props({ padding: { bottom: 220 } })} />);
      expect(parseFloat(screen.getByTestId('map-attribution').style.bottom)).toBe(bare + 220);
    });
  });

  describe('with stops that stand a few metres apart', () => {
    /** Two stops four metres apart, and one far from both. */
    const crowded: MapRoute = {
      ...first,
      stops: [
        { id: 'cafe', order: 1, position: [2.002, 1.002], kind: 'break', label: 'The Café' },
        { id: 'hall', order: 2, position: [2.002036, 1.002], kind: 'place', label: 'The Hall' },
        { id: 'mill', order: 3, position: [2.006, 1.004], kind: 'place', label: 'The Mill' },
      ],
    };
    /** The camera came to rest so close. */
    const zoomed = (zoom: number) => {
      act(() => {
        (last(given.map).onRegionDidChange as (event: unknown) => void)({ nativeEvent: { zoom } });
      });
    };
    const stops = () => given.markers.slice(-crowded.stops.length);

    it('moves them apart on the screen once the camera says how close it looks, and keeps their true places', () => {
      show(<MapView {...props({ routes: [crowded] })} />);
      expect(stops().map((marker) => marker.offset)).toEqual([
        [0, 0],
        [0, 0],
        [0, 0],
      ]);

      zoomed(16);
      const [cafe, hall, mill] = stops().map((marker) => marker.offset as number[]);
      expect(cafe?.[0]).toBeLessThan(0);
      expect(hall?.[0]).toBeGreaterThan(0);
      expect(mill).toEqual([0, 0]);
      expect(stops().map((marker) => marker.lngLat)).toEqual(
        crowded.stops.map((stop) => [...stop.position]),
      );
    });

    it('lets them back to their places as the camera comes closer', () => {
      show(<MapView {...props({ routes: [crowded] })} />);
      zoomed(16);
      zoomed(21);

      expect(stops().map((marker) => marker.offset)).toEqual([
        [0, 0],
        [0, 0],
        [0, 0],
      ]);
    });
  });
});

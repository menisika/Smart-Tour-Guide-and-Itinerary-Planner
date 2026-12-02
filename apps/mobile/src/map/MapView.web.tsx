import 'maplibre-gl/dist/maplibre-gl.css';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { Txt } from '../ui/base/Txt';
import { useTheme } from '../ui/theme/theme';
import { approvedStyles } from './approved-styles';
import { Attribution } from './Attribution';
import { WEB_MAP_FILES } from './map-files';
import { composeStyle } from './map-style';
import type { MapPosition, MapViewProps } from './map-view.types';
import { MeOnMap, StopOnMap } from './marks';
import { routeCollection, stopMarks } from './route-data';
import type { WebMap } from './web-engine';

/**
 * The map on the web: MapLibre GL JS over the city's archive in the public
 * bucket (ADR-0008, points 2 and 3).
 *
 * A page with a map is rendered on the server like any other, so nothing
 * here names MapLibre GL JS when the file is read: the server renders the
 * frame — the ground, the name of the map, the attribution — and the browser
 * loads the renderer (`web-engine.ts`) once the frame is on the page. A
 * browser that cannot draw says so in the frame.
 */

/** A browser draws the map with WebGL 2; a DOM without a renderer — a test, an old browser — has none. */
function canDraw(): boolean {
  return typeof WebGL2RenderingContext !== 'undefined';
}

/** Whether a browser can draw never changes while a page is open. */
const never = () => () => undefined;
/** The server cannot know: it renders the frame of a map that will be drawn. */
const assumed = () => true;

/** A mark of the design system standing on the map: drawn by React into an element MapLibre holds in place. */
function Standing({
  map,
  position,
  children,
}: {
  readonly map: WebMap;
  readonly position: MapPosition;
  readonly children: ReactNode;
}) {
  const [element] = useState(() => document.createElement('div'));
  const [longitude, latitude] = position;
  const at = useRef<MapPosition>([longitude, latitude]);
  const standing = useRef<ReturnType<WebMap['stand']> | null>(null);

  useEffect(() => {
    at.current = [longitude, latitude];
    standing.current?.moveTo(at.current);
  }, [longitude, latitude]);

  useEffect(() => {
    const mark = map.stand(element, at.current);
    standing.current = mark;
    return () => {
      standing.current = null;
      mark.remove();
    };
  }, [map, element]);

  return createPortal(children, element);
}

export function MapView({
  source,
  language,
  bounds,
  routes,
  start,
  finish,
  me,
  onPick,
  onStopPress,
  accessibilityLabel,
}: MapViewProps) {
  const theme = useTheme();
  const { t } = useTranslator();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [map, setMap] = useState<WebMap | null>(null);
  const [failed, setFailed] = useState(false);
  const drawable = useSyncExternalStore(never, canDraw, assumed);

  const archiveUrl = source?.archiveUrl ?? null;
  const style = useMemo(
    () =>
      composeStyle(approvedStyles[theme.scheme], {
        archiveUrl,
        glyphs: WEB_MAP_FILES.glyphs,
        language,
        route: routeCollection({ routes, start, finish }),
      }),
    [theme.scheme, archiveUrl, language, routes, start, finish],
  );
  const [west, south, east, north] = bounds ?? [];
  const shown = useMemo(
    () =>
      west === undefined || south === undefined || east === undefined || north === undefined
        ? null
        : ([west, south, east, north] as const),
    [west, south, east, north],
  );

  // What the map is started with, and whom a tap is told to: read when they are needed.
  const latest = useRef({ style, shown, accessibilityLabel, onPick });
  useEffect(() => {
    latest.current = { style, shown, accessibilityLabel, onPick };
  });

  useEffect(() => {
    // On the web a view is its element.
    const container = frame.current as unknown as HTMLElement | null;
    if (container === null || !drawable) return undefined;

    let gone = false;
    let started: WebMap | undefined;
    void import('./web-engine')
      .then(({ WebMap: Engine }) => {
        if (gone) return;
        started = new Engine({
          container,
          style: latest.current.style,
          bounds: latest.current.shown,
          label: latest.current.accessibilityLabel,
          onPick: (position) => latest.current.onPick?.(position),
        });
        setMap(started);
      })
      .catch((error: unknown) => {
        // The renderer did not load, or the browser refused it a canvas.
        console.error(error);
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      started?.remove();
    };
  }, [drawable]);

  useEffect(() => {
    map?.setStyle(style);
  }, [map, style]);

  const framed = useRef(false);
  useEffect(() => {
    if (map === null) {
      framed.current = false;
      return;
    }
    // The map starts at what it is asked to show; it glides only to what is asked next.
    if (shown !== null && framed.current) map.show(shown, !theme.still);
    framed.current = true;
  }, [map, shown, theme.still]);

  useEffect(() => {
    map?.setLabel(accessibilityLabel);
  }, [map, accessibilityLabel]);

  const unavailable = failed || !drawable;

  return (
    <View
      role="group"
      aria-label={accessibilityLabel}
      style={{ flex: 1, minHeight: theme.size.target, backgroundColor: theme.color.mGround }}
      testID="map"
    >
      <View ref={frame} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
      {map === null
        ? null
        : [
            me == null ? null : (
              <Standing key="me" map={map} position={me}>
                <MeOnMap />
              </Standing>
            ),
            ...stopMarks(routes).map((mark) => (
              <Standing key={mark.key} map={map} position={mark.stop.position}>
                <StopOnMap mark={mark} onPress={onStopPress} />
              </Standing>
            )),
          ]}
      {unavailable ? (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: theme.space[16],
          }}
        >
          <Txt type="label" tone="ink2" centred>
            {t('map.unavailable')}
          </Txt>
        </View>
      ) : null}
      {source == null ? null : <Attribution text={source.attribution} />}
    </View>
  );
}

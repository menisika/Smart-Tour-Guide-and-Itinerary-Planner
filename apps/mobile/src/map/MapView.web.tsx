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
import { coveredBy, sameBounds } from './camera';
import { KeyFocus } from './KeyFocus';
import { WEB_MAP_FILES } from './map-files';
import { composeStyle } from './map-style';
import type { MapBounds, MapPosition, MapViewProps } from './map-view.types';
import { MeOnMap, StopOnMap, TerminusOnMap, useRouteCollection } from './marks';
import { stopMarks, terminusMarks } from './route-data';
import { arrange, squaresAround } from './spread';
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

/** A sixteenth of a zoom level: marks are arranged anew this often while the map comes closer, and no oftener. */
const ZOOM_STEP = 16;

const AT_ITS_PLACE = [0, 0] as const;

/**
 * A mark of the design system standing on the map: drawn by React into an
 * element MapLibre holds in place. `offset` moves it on the screen from its
 * position, which stays where it is — how marks that would overlap stand
 * apart (`spread.ts`). A mark that stands `above` lies over every other.
 */
function Standing({
  map,
  position,
  offset = AT_ITS_PLACE,
  above = false,
  children,
}: {
  readonly map: WebMap;
  readonly position: MapPosition;
  readonly offset?: readonly [x: number, y: number] | undefined;
  readonly above?: boolean;
  readonly children: ReactNode;
}) {
  const [element] = useState(() => {
    const made = document.createElement('div');
    // Marks are drawn in the order they were stood, and a stop stood again later would cover a start.
    if (above) made.style.zIndex = '1';
    return made;
  });
  const [longitude, latitude] = position;
  const [right, down] = offset;
  const at = useRef<MapPosition>([longitude, latitude]);
  const by = useRef<readonly [number, number]>([right, down]);
  const standing = useRef<ReturnType<WebMap['stand']> | null>(null);

  useEffect(() => {
    at.current = [longitude, latitude];
    standing.current?.moveTo(at.current);
  }, [longitude, latitude]);

  useEffect(() => {
    by.current = [right, down];
    standing.current?.offsetBy(by.current);
  }, [right, down]);

  useEffect(() => {
    const mark = map.stand(element, at.current);
    mark.offsetBy(by.current);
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
  padding,
  routes,
  area,
  start,
  finish,
  me,
  onPick,
  pickKeys,
  onStopPress,
  accessibilityLabel,
}: MapViewProps) {
  const theme = useTheme();
  const { t } = useTranslator();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [map, setMap] = useState<WebMap | null>(null);
  const [failed, setFailed] = useState(false);
  /** How close the map looks, in sixteenths of a level; not known until it is started. */
  const [zoom, setZoom] = useState<number | null>(null);
  /** How many times the camera has stopped: a mark's place in the frame is read anew each time. */
  const [moves, setMoves] = useState(0);
  /** The map has the focus, and it came from a keyboard: the ring is drawn. */
  const [keyFocus, setKeyFocus] = useState(false);
  const drawable = useSyncExternalStore(never, canDraw, assumed);

  const marks = useMemo(() => stopMarks(routes), [routes]);
  const termini = useMemo(() => terminusMarks(start, finish), [start, finish]);
  // Stops that would stand on one another are moved apart on the screen, and
  // away from the start and the finish, which keep their points; the line
  // stays where it runs.
  const arranged = useMemo(
    () =>
      arrange(
        [...marks.map((mark) => mark.stop.position), ...termini.map((end) => end.position)],
        zoom,
        theme.size.target,
        [...marks.map(() => false), ...termini.map(() => true)],
      ),
    [marks, termini, zoom, theme.size.target],
  );
  const route = useRouteCollection({ routes, area, zoom, stops: marks, arranged, termini, me });
  // Once every mark stands where the arrangement puts it — the marks' own effects run first —,
  // the renderer is told which zoom it holds for: no mark is reached at another (`web-engine.ts`).
  useEffect(() => {
    map?.arrangedFor(zoom);
  }, [map, zoom, arranged]);
  const archiveUrl = source?.archiveUrl ?? null;
  const style = useMemo(
    () =>
      composeStyle(approvedStyles[theme.scheme], {
        archiveUrl,
        glyphs: WEB_MAP_FILES.glyphs,
        language,
        route,
      }),
    [theme.scheme, archiveUrl, language, route],
  );

  const [west, south, east, north] = bounds ?? [];
  const shown = useMemo(
    () =>
      west === undefined || south === undefined || east === undefined || north === undefined
        ? null
        : ([west, south, east, north] as const),
    [west, south, east, north],
  );

  const { top, right, bottom, left } = coveredBy(padding);
  const covered = useMemo(() => ({ top, right, bottom, left }), [top, right, bottom, left]);

  // What the map is started with, and whom a tap is told to: read when they are needed.
  const latest = useRef({ style, shown, covered, accessibilityLabel, onPick });
  useEffect(() => {
    latest.current = { style, shown, covered, accessibilityLabel, onPick };
  });
  /**
   * What the renderer was last asked to show. The renderer is started a
   * moment after the frame is on the page, and a screen may ask for something
   * else in that moment — so what to show next is told by this, never by
   * whether the renderer has been started.
   */
  const asked = useRef<MapBounds | null>(null);

  useEffect(() => {
    // On the web a view is its element.
    const container = frame.current as unknown as HTMLElement | null;
    if (container === null || !drawable) return undefined;

    let gone = false;
    let started: WebMap | undefined;
    void import('./web-engine')
      .then(({ WebMap: Engine }) => {
        if (gone) return;
        const first = latest.current.shown;
        started = new Engine({
          container,
          style: latest.current.style,
          bounds: first,
          covered: latest.current.covered,
          label: latest.current.accessibilityLabel,
          onPick: (position) => latest.current.onPick?.(position),
          onKeyFocus: setKeyFocus,
          onZoom: (level) => {
            setZoom(Math.round(level * ZOOM_STEP) / ZOOM_STEP);
          },
          onMoved: () => {
            setMoves((held) => held + 1);
          },
        });
        asked.current = first;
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
      asked.current = null;
    };
  }, [drawable]);

  useEffect(() => {
    map?.setStyle(style);
  }, [map, style]);

  useEffect(() => {
    if (map === null || shown === null) return;
    const before = asked.current;
    if (before !== null && sameBounds(before, shown)) return;
    asked.current = shown;
    // A map that showed nothing is simply there; it glides only from what it showed before.
    map.show(shown, before !== null && !theme.still);
  }, [map, shown, theme.still]);

  useEffect(() => {
    // The renderer knows what covers it and moves only when that changes.
    map?.setCovered(covered, !theme.still);
  }, [map, covered, theme.still]);

  useEffect(() => {
    map?.setLabel(accessibilityLabel);
  }, [map, accessibilityLabel]);

  // A point is picked when the screen takes one; the keys are told only then.
  const keys = onPick === undefined ? null : (pickKeys ?? '');
  useEffect(() => {
    map?.setPicking(keys);
  }, [map, keys]);

  const unavailable = failed || !drawable;

  // How far each end stands from the edges of the map in sight once the camera has stopped: its
  // name keeps inside, clear of the edges and of the controls over the map.
  const rooms = useMemo(
    () => termini.map((end) => (map === null || moves === 0 ? null : map.roomAt(end.position))),
    [map, termini, moves],
  );

  // Where the stops are drawn around a point: the name of a start or a finish keeps clear of them.
  const around = (center: MapPosition) =>
    squaresAround(
      center,
      marks.map((mark, index) => ({ position: mark.stop.position, arranged: arranged[index] })),
      zoom,
    );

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
            ...marks.map((mark, index) => (
              <Standing
                key={mark.key}
                map={map}
                position={mark.stop.position}
                offset={arranged[index]?.offset}
              >
                <StopOnMap
                  mark={mark}
                  side={arranged[index]?.side ?? theme.size.target}
                  onPress={onStopPress}
                />
              </Standing>
            )),
            ...termini.map((end, index) => (
              <Standing key={`terminus-${end.end}`} map={map} position={end.position} above>
                <TerminusOnMap
                  end={end.end}
                  around={around(end.position)}
                  room={rooms[index] ?? null}
                />
              </Standing>
            )),
          ]}
      {keyFocus && !unavailable ? <KeyFocus covered={covered} keys={keys} /> : null}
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
      {source == null ? null : <Attribution text={source.attribution} covered={covered} />}
    </View>
  );
}

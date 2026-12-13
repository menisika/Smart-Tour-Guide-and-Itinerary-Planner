import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  type CameraRef,
  type LayerProps,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { useTheme } from '../ui/theme/theme';
import { approvedStyles } from './approved-styles';
import { Attribution } from './Attribution';
import { CLOSEST_ZOOM, coveredBy, frame, roomAround } from './camera';
import { PHONE_MAP_FILES } from './map-files';
import { composeStyle, phoneStyle, ROUTE_SOURCE } from './map-style';
import type { MapPosition, MapViewProps } from './map-view.types';
import { Terminus, TERMINUS_SQUARE } from '../ui/map/PlanMarks';
import {
  MeOnMap,
  nameGap,
  StopFace,
  stopLabel,
  terminusLabel,
  useNameBox,
  useRouteCollection,
} from './marks';
import { stopMarks, terminusMarks, type RouteCollection, type TerminusMark } from './route-data';
import { arrange, nameSide, squaresAround, type NameSide, type Square } from './spread';

/**
 * The map on the phone: MapLibre Native over the city's archive in the public
 * bucket, read by range requests as the web reads it (ADR-0008, points 2 and
 * 3). The style and the glyph ranges are files of the application, so only
 * the tiles need the network.
 *
 * The web has its own twin of this file, `MapView.web.tsx`; both draw the
 * same style (`map-style.ts`) and stand the same marks on it (`marks.tsx`).
 */

const NO_ROUTE: RouteCollection = { type: 'FeatureCollection', features: [] };

/** A frame whose size is not known yet: the room around what is shown is not cut down for it. */
const NOT_LAID_OUT = { width: Infinity, height: Infinity };

/** A sixteenth of a zoom level: marks are arranged anew this often while the camera comes closer, and no oftener. */
const ZOOM_STEP = 16;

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
  onStopPress,
  accessibilityLabel,
}: MapViewProps) {
  const theme = useTheme();
  const { t } = useTranslator();

  const archiveUrl = source?.archiveUrl ?? null;
  // The base map alone: the Route is added to the running map, so that
  // another option does not load the base map again (`phoneStyle`).
  const { base, routeLayers } = useMemo(
    () =>
      phoneStyle(
        composeStyle(approvedStyles[theme.scheme], {
          archiveUrl,
          glyphs: PHONE_MAP_FILES.glyphs,
          language,
          route: NO_ROUTE,
        }),
      ),
    [theme.scheme, archiveUrl, language],
  );

  const [west, south, east, north] = bounds ?? [];
  /** What the camera is fitted to: the bounds a screen asks for, never less than a street's worth of ground. */
  const fitted = useMemo((): [number, number, number, number] | null => {
    if (west === undefined || south === undefined || east === undefined || north === undefined) {
      return null;
    }
    const [w, s, e, n] = frame([west, south, east, north]);
    return [w, s, e, n];
  }, [west, south, east, north]);

  const { top, right, bottom, left } = coveredBy(padding);
  const covered = useMemo(() => ({ top, right, bottom, left }), [top, right, bottom, left]);
  /** The size of the frame, once the system has laid it out. */
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const room = useMemo(() => roomAround(covered, size ?? NOT_LAID_OUT), [covered, size]);

  const camera = useRef<CameraRef>(null);
  /**
   * A screen changes the size of the map — a form gives way to the map, a
   * sheet comes up. MapLibre Native keeps its centre and its zoom, and what
   * the screen asked to see would no longer be in the frame; so what is shown
   * is fitted into the new frame, at once. The first frame is where the
   * camera starts, and needs no telling.
   */
  const laidOut = (next: { width: number; height: number }) => {
    if (size?.width === next.width && size.height === next.height) return;
    setSize(next);
    if (size === null || fitted === null) return;
    try {
      camera.current?.fitBounds(fitted, { padding: roomAround(covered, next), duration: 0 });
    } catch {
      // The native map is not up yet: it starts in this frame, with nothing to correct.
    }
  };

  /** How close the camera looks, in sixteenths of a level; not known until it has moved once. */
  const [zoom, setZoom] = useState<number | null>(null);
  const looking = (level: number) => {
    setZoom(Math.round(level * ZOOM_STEP) / ZOOM_STEP);
  };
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

  /**
   * Whether a press of the map fell on a mark drawn in full. MapLibre Native
   * tells the map of a press on a marker as well, and a press on a mark is the
   * mark's own: only the map itself is picked from, as on the web — a spare
   * Place chosen by its mark is not also looked for under it.
   */
  const onAMark = (at: MapPosition) =>
    squaresAround(
      at,
      marks.flatMap((mark, index) =>
        mark.faint ? [] : [{ position: mark.stop.position, arranged: arranged[index] }],
      ),
      zoom,
    ).some((square) => Math.abs(square.x) <= square.half && Math.abs(square.y) <= square.half);

  return (
    <View
      style={{ flex: 1, backgroundColor: theme.color.mGround }}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        laidOut({ width, height });
      }}
      testID="map"
    >
      <Map
        accessibilityLabel={accessibilityLabel}
        mapStyle={base as unknown as StyleSpecification}
        // The plan is seen from above, north up.
        touchRotate={false}
        touchPitch={false}
        compass={false}
        // The component credits the data itself, in words that are always in sight.
        attribution={false}
        logo={false}
        onPress={(event) => {
          const at = event.nativeEvent.lngLat;
          if (!onAMark(at)) onPick?.(at);
        }}
        onRegionIsChanging={(event) => {
          looking(event.nativeEvent.zoom);
        }}
        onRegionDidChange={(event) => {
          looking(event.nativeEvent.zoom);
        }}
      >
        {/*
          The camera is told what to show by its properties, whenever they
          change — also when the first bounds come after the map is on the
          screen: nothing here remembers whether the map has been started.
        */}
        <Camera
          ref={camera}
          maxZoom={CLOSEST_ZOOM}
          {...(fitted === null
            ? {}
            : {
                initialViewState: { bounds: fitted, padding: room },
                bounds: fitted,
                padding: room,
                duration: theme.still ? 0 : theme.motion.duration.move,
                easing: 'ease' as const,
              })}
        />
        {/* A new style is a new map: the Route is added to it afresh, in its places among the new layers. */}
        <GeoJSONSource
          key={`${theme.scheme}/${archiveUrl ?? ''}/${language}`}
          id={ROUTE_SOURCE}
          data={route}
        >
          {routeLayers.map(({ layer, beforeId }) => {
            // A layer of the style is what the component takes, word for word.
            const placed = {
              ...layer,
              source: ROUTE_SOURCE,
              ...(beforeId === undefined ? {} : { beforeId }),
            } as unknown as LayerProps;
            return <Layer key={layer.id} {...placed} />;
          })}
        </GeoJSONSource>
        {me == null ? null : (
          <Marker id="me" lngLat={[me[0], me[1]]} anchor="center">
            <MeOnMap />
          </Marker>
        )}
        {marks.map((mark, index) => (
          <Marker
            key={mark.key}
            id={mark.key}
            lngLat={[mark.stop.position[0], mark.stop.position[1]]}
            anchor="center"
            offset={[arranged[index]?.offset[0] ?? 0, arranged[index]?.offset[1] ?? 0]}
            // A stop of an option only offered beside the chosen one is a faint picture, named by the list.
            accessible={!mark.faint}
            {...(mark.faint
              ? { importantForAccessibility: 'no-hide-descendants' as const }
              : {
                  accessibilityRole:
                    onStopPress === undefined ? ('image' as const) : ('button' as const),
                  accessibilityLabel: stopLabel(t, mark.stop),
                })}
            {...(onStopPress === undefined || mark.faint
              ? {}
              : {
                  onPress: () => {
                    onStopPress(mark.routeId, mark.stop.id);
                  },
                })}
          >
            <StopFace mark={mark} side={arranged[index]?.side ?? theme.size.target} />
          </Marker>
        ))}
        {termini.map((end) => (
          <TerminusMarker
            key={`terminus-${end.end}`}
            end={end}
            label={terminusLabel(t, end.end)}
            around={squaresAround(
              end.position,
              marks.map((mark, index) => ({
                position: mark.stop.position,
                arranged: arranged[index],
              })),
              zoom,
            )}
          />
        ))}
      </Map>
      {source == null ? null : <Attribution text={source.attribution} covered={covered} />}
    </View>
  );
}

/** The edge of a start or a finish the marker is held by: the side of the square away from its name. */
const ANCHOR_OF_NAME = {
  right: 'left',
  none: 'left',
  left: 'right',
  above: 'bottom',
  below: 'top',
} as const;

/** How far the marker is moved so that its square, not its middle, stands on the point. */
function squareOnPoint(side: NameSide): [number, number] {
  const half = TERMINUS_SQUARE / 2;
  if (side === 'left') return [half, 0];
  if (side === 'above') return [0, half];
  if (side === 'below') return [0, -half];
  return [-half, 0];
}

/**
 * A start or a finish on the phone's map: the square stands on the point, and
 * its name beside it on the side the stops `around` it leave clear.
 */
function TerminusMarker({
  end,
  label,
  around,
}: {
  readonly end: TerminusMark;
  readonly label: string;
  readonly around: readonly Square[];
}) {
  const { space } = useTheme();
  const box = useNameBox();
  const side =
    box.size === null ? 'right' : nameSide(around, { gap: nameGap(space[6]), ...box.size });
  return (
    <Marker
      id={`terminus-${end.end}`}
      lngLat={[end.position[0], end.position[1]]}
      anchor={ANCHOR_OF_NAME[side]}
      offset={squareOnPoint(side)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      <Terminus name={label} side={side} onNameLayout={box.onLayout} />
    </Marker>
  );
}

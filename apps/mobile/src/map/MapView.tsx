import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  type LayerProps,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';
import { View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { useTheme } from '../ui/theme/theme';
import { approvedStyles } from './approved-styles';
import { Attribution } from './Attribution';
import { CLOSEST_ZOOM, FRAME_PADDING, frame } from './camera';
import { PHONE_MAP_FILES } from './map-files';
import { composeStyle, phoneStyle, ROUTE_SOURCE } from './map-style';
import type { MapViewProps } from './map-view.types';
import { MeOnMap, StopFace, stopLabel } from './marks';
import { routeCollection, stopMarks, type RouteCollection } from './route-data';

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
  const route = useMemo(() => routeCollection({ routes, start, finish }), [routes, start, finish]);

  const [west, south, east, north] = bounds ?? [];
  const shown = useMemo(() => {
    if (west === undefined || south === undefined || east === undefined || north === undefined) {
      return null;
    }
    const [w, s, e, n] = frame([west, south, east, north]);
    return {
      bounds: [w, s, e, n] as [number, number, number, number],
      padding: {
        top: FRAME_PADDING,
        right: FRAME_PADDING,
        bottom: FRAME_PADDING,
        left: FRAME_PADDING,
      },
    };
  }, [west, south, east, north]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.mGround }} testID="map">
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
        onPress={(event) => onPick?.(event.nativeEvent.lngLat)}
      >
        <Camera
          maxZoom={CLOSEST_ZOOM}
          {...(shown === null
            ? {}
            : {
                initialViewState: shown,
                ...shown,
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
        {stopMarks(routes).map((mark) => (
          <Marker
            key={mark.key}
            id={mark.key}
            lngLat={[mark.stop.position[0], mark.stop.position[1]]}
            anchor="center"
            accessible
            accessibilityRole={onStopPress === undefined ? 'image' : 'button'}
            accessibilityLabel={stopLabel(t, mark.stop)}
            {...(onStopPress === undefined
              ? {}
              : {
                  onPress: () => {
                    onStopPress(mark.routeId, mark.stop.id);
                  },
                })}
          >
            <StopFace mark={mark} />
          </Marker>
        ))}
      </Map>
      {source == null ? null : <Attribution text={source.attribution} />}
    </View>
  );
}

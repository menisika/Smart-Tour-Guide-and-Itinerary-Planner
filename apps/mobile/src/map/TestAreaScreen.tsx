import { useMemo } from 'react';
import { View } from 'react-native';

import area from '../../scripts/map-test-area/fixture/test-area.json';
import { useTranslator } from '../i18n/LocaleProvider';
import { MapView } from './MapView';
import type { MapBounds, MapPosition, MapRoute } from './map-view.types';

/**
 * The test area of the map on a screen of its own: the fixture of
 * `scripts/map-test-area`, read from a bucket, with a Route of three stops
 * drawn over it. It is what the recorded check of the map on a phone opens,
 * and the same page of the web build (docs/development.md, "The map").
 *
 * Where the archive is comes from the build, as the address of the API does:
 * `EXPO_PUBLIC_MAP_TEST_ARCHIVE` holds the address the cutting script printed
 * after `--put`. A build that was given none shows the ground alone.
 *
 * The names of the streets follow the language of the interface, so the same
 * screen shows them in the script of each.
 */
function archiveAddress(): string | null {
  // Written out in full: Metro inlines `process.env.EXPO_PUBLIC_…` only in this form.
  const configured: unknown = process.env.EXPO_PUBLIC_MAP_TEST_ARCHIVE;
  return typeof configured === 'string' && configured !== '' ? configured : null;
}

const BOUNDS = area.bounds as unknown as MapBounds;

/** A point of the area by how far across and how far up it lies, from 0 to 1. */
function at(across: number, up: number): MapPosition {
  const [west, south, east, north] = BOUNDS;
  return [west + (east - west) * across, south + (north - south) * up];
}

export function TestAreaScreen() {
  const { t, locale } = useTranslator();
  const archiveUrl = archiveAddress();

  const drawn = useMemo(() => {
    const start = at(0.22, 0.3);
    const stops = [at(0.4, 0.58), at(0.62, 0.42), at(0.76, 0.7)] as const;
    const route: MapRoute = {
      id: 'test-area',
      emphasis: 'chosen',
      legLines: [
        [start, at(0.3, 0.52), stops[0]],
        [stops[0], at(0.52, 0.56), stops[1]],
        [stops[1], at(0.72, 0.5), stops[2]],
      ],
      stops: stops.map((position, index) => ({
        id: String(index + 1),
        order: index + 1,
        position,
        kind: 'place' as const,
        // The area is data and its Places are nobody's: a stop is named by the map it stands on.
        label: t('map.label'),
      })),
    };
    return { start, routes: [route], me: at(0.26, 0.42) };
  }, [t]);

  return (
    <View style={{ flex: 1 }}>
      <MapView
        source={archiveUrl === null ? null : { archiveUrl, attribution: area.attribution }}
        language={locale}
        bounds={BOUNDS}
        routes={drawn.routes}
        start={drawn.start}
        me={drawn.me}
        accessibilityLabel={t('map.label')}
      />
    </View>
  );
}

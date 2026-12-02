import { View } from 'react-native';

import type { MapViewProps } from './map-view.types';

/**
 * PLACEHOLDER of the contract of S1.1-09: an empty frame with the interface of
 * the map, so that screens are written against it while the lane of the map
 * builds the component. The lane replaces this file — and adds its web twin.
 */
export function MapView({ accessibilityLabel }: MapViewProps) {
  return (
    <View accessible accessibilityLabel={accessibilityLabel} style={{ flex: 1 }} testID="map" />
  );
}

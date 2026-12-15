import { Image, View, type ImageSourcePropType, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { useTheme } from '../theme/theme';
import { kindIcon } from './kind-sign';

export { kindIcon } from './kind-sign';

export interface ThumbProps {
  /** The photograph of the Place; without one, the sign of its kind stands on a tile of the map. */
  readonly photo?: ImageSourcePropType | undefined;
  readonly kind: string;
  /** The side of the thumbnail. */
  readonly size: number;
  /** A disc rather than a rounded square, as in a row of photographs. */
  readonly round?: boolean;
  /** A ring of this colour parts the disc from the one it overlaps. */
  readonly ring?: string;
  readonly style?: ViewStyle;
}

/**
 * The thumbnail of a Place (design/system/parts/route.js, `thumb`): its
 * photograph, or the sign of its kind on a tile of the map's ground. It is a
 * picture beside the Place's name, so it says nothing to a screen reader.
 *
 * The photograph lies over the sign: while it loads, and where it cannot be
 * fetched — a saved Route opened with no network —, the sign of the kind
 * stands in its place, never an empty square (S1.11-01).
 */
export function Thumb({ photo, kind, size, round = false, ring, style }: ThumbProps) {
  const theme = useTheme();
  const borderRadius = round ? theme.radius.full : theme.radius.s;
  const shadow = ring === undefined ? theme.lift.thumb : `0 0 0 2px ${ring}`;
  return (
    <View
      aria-hidden
      style={[
        {
          width: size,
          height: size,
          borderRadius,
          boxShadow: shadow,
          backgroundColor: theme.color.mBuilding,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <Icon name={kindIcon(kind)} tone="ink2" size={Math.min(22, size * 0.6)} />
      {photo === undefined ? null : (
        <Image
          source={photo}
          alt=""
          resizeMode="cover"
          style={{ position: 'absolute', top: 0, left: 0, width: size, height: size, borderRadius }}
        />
      )}
    </View>
  );
}

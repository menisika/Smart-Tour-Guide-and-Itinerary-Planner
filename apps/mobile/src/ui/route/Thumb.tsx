import { Image, View, type ImageSourcePropType, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { icons, type IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/**
 * The sign of a kind of the base where its name is not the name of an icon
 * (design/system/icons.js, `kindSigns`): the kinds of `contracts` are broad,
 * and each takes the sign that says what most of its Places are.
 */
const KIND_SIGNS: Readonly<Record<string, IconName>> = {
  nature: 'park',
  venue: 'cup',
  'memorial-plaque': 'monument',
  entertainment: 'theatre',
  'entertainment-by-session': 'theatre',
};

/** The icon of a kind of Place; a building when the kind has no icon of its own. */
export function kindIcon(kind: string): IconName {
  const sign = KIND_SIGNS[kind];
  if (sign !== undefined) return sign;
  return kind in icons ? (kind as IconName) : 'building';
}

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
      {photo === undefined ? (
        <Icon name={kindIcon(kind)} tone="ink2" size={Math.min(22, size * 0.6)} />
      ) : (
        <Image
          source={photo}
          alt=""
          resizeMode="cover"
          style={{ width: size, height: size, borderRadius }}
        />
      )}
    </View>
  );
}

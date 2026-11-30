import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { kindIcon } from '../route/Thumb';
import { useTheme } from '../theme/theme';

const HEIGHT = 32;
const TAIL = 10;

/**
 * A Place as it stands on the tilted map of the way
 * (design/system/parts/map.js, `pinBadge`): a badge with the sign of its kind
 * and its number, pointing down at its walls. The one being told takes the
 * accent; one behind takes the colour of the line.
 */
export function PinBadge({
  order,
  kind,
  state = 'next',
}: {
  readonly order: number;
  readonly kind: string;
  readonly state?: 'next' | 'current' | 'done';
}) {
  const theme = useTheme();
  const { color, space } = theme;
  const fill = state === 'current' ? color.accent : state === 'done' ? color.line : color.marker;
  const ink = state === 'current' ? 'onAccent' : state === 'done' ? 'marker' : 'onMarker';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[4],
        height: HEIGHT,
        paddingLeft: space[8],
        paddingRight: space[10],
        borderRadius: theme.radius.full,
        backgroundColor: fill,
        boxShadow: theme.lift.marker,
      }}
    >
      <View
        style={{
          position: 'absolute',
          left: '50%',
          bottom: -TAIL / 2,
          width: TAIL,
          height: TAIL,
          borderRadius: 2,
          backgroundColor: fill,
          transform: [{ translateX: -TAIL / 2 }, { rotate: '45deg' }],
        }}
      />
      <Icon name={kindIcon(kind)} tone={ink} size={17} />
      <Txt type="numeral" tone={ink}>
        {order}
      </Txt>
    </View>
  );
}

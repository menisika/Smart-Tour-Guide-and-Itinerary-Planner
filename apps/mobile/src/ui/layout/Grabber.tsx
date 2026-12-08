import { View } from 'react-native';

import { Touch } from '../base/Touch';
import { useTheme } from '../theme/theme';

/** The part of the sheet the grabber takes; it reaches over what lies under it. */
const TAKES = 24;
const BAR_TOP = 9;
/** How far the ring of keyboard focus stands from the bar: it stays inside what the grabber takes. */
const RING_AROUND = { x: 14, y: 6 } as const;

/**
 * The grabber of a sheet. It is a control with a name, as wide as the sheet
 * and a full target high: a sheet is never opened or closed by dragging alone
 * (WCAG 2.2, criterion 2.5.7). The bar drawn in it is only its sign.
 */
export function Grabber({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress?: () => void;
}) {
  const theme = useTheme();
  const android = theme.system === 'android';
  const bar = { width: android ? 32 : 36, height: android ? 4 : 5 };
  const ring = {
    width: bar.width + 2 * RING_AROUND.x,
    height: bar.height + 2 * RING_AROUND.y,
  };
  return (
    <Touch
      accessibilityLabel={label}
      onPress={onPress}
      // The reach of the grabber runs under the head of the sheet; its ring goes
      // round the bar, in the strip the grabber takes, and covers no word of the head.
      ringFrame={{
        top: BAR_TOP - RING_AROUND.y,
        bottom: undefined,
        left: '50%',
        right: undefined,
        marginLeft: -ring.width / 2,
        ...ring,
        borderRadius: ring.height / 2,
      }}
      style={{
        zIndex: 1,
        alignSelf: 'stretch',
        alignItems: 'center',
        height: theme.size.target,
        marginBottom: TAKES - theme.size.target,
        paddingTop: BAR_TOP,
      }}
    >
      <View
        style={{
          ...bar,
          borderRadius: 3,
          backgroundColor: theme.color.ink3,
        }}
      />
    </Touch>
  );
}

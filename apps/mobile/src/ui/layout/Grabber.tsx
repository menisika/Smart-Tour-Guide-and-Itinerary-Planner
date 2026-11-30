import { View } from 'react-native';

import { Touch } from '../base/Touch';
import { useTheme } from '../theme/theme';

/** The part of the sheet the grabber takes; it reaches over what lies under it. */
const TAKES = 24;
const BAR_TOP = 9;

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
  return (
    <Touch
      accessibilityLabel={label}
      onPress={onPress}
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
          width: android ? 32 : 36,
          height: android ? 4 : 5,
          borderRadius: 3,
          backgroundColor: theme.color.ink3,
        }}
      />
    </Touch>
  );
}

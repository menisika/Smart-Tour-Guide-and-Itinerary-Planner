import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { weight } from './face';

/**
 * Who made a photograph and under which licence, said wherever one is large:
 * white words on the shade of the photograph, at its corner.
 */
export function Credit({
  text,
  style,
}: {
  readonly text: string;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View
      style={[
        {
          position: 'absolute',
          right: space[8],
          bottom: space[8],
          maxWidth: '92%',
          paddingVertical: space[2],
          paddingHorizontal: space[6],
          borderRadius: theme.radius.xs,
          backgroundColor: theme.color.photoScrim,
        },
        style,
      ]}
    >
      <Txt type="micro" tone="onPhoto" numberOfLines={1} style={weight(500)}>
        {text}
      </Txt>
    </View>
  );
}

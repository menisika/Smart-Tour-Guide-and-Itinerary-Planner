import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/**
 * A few measures side by side (design/system/parts/route.js, `figures`):
 * each a number in the timetable's numerals over its name.
 */
export function Figures({
  items,
}: {
  readonly items: readonly { readonly label: string; readonly value: string }[];
}) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[12] }}>
      {items.map((item) => (
        <View key={item.label}>
          <Txt type="caption" tone="ink2">
            {item.label}
          </Txt>
          <Txt type="clockM" numberOfLines={1} style={{ marginTop: space[2] }}>
            {item.value}
          </Txt>
        </View>
      ))}
    </View>
  );
}

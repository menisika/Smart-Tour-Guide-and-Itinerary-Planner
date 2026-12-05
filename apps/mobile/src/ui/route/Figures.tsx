import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { FigureText } from './FigureText';

/** The sign before the name of a measure. */
const SIGN = 14;

/**
 * A few measures side by side (design/system/parts/route.js, `figures`):
 * each a number in the timetable's numerals under its name, the name in the
 * ink of names and, where it has one, after its sign.
 */
export function Figures({
  items,
}: {
  readonly items: readonly {
    readonly label: string;
    readonly value: string;
    readonly icon?: IconName;
  }[];
}) {
  const { space } = useTheme();
  return (
    // Where the measures do not fit side by side — clocks of twelve hours on a
    // phone, large text — the last go to a row of their own, each whole.
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        columnGap: space[12],
        rowGap: space[8],
      }}
    >
      {items.map((item) => (
        <View key={item.label}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            {item.icon === undefined ? null : <Icon name={item.icon} tone="inkLabel" size={SIGN} />}
            <Txt type="caption" tone="inkLabel">
              {item.label}
            </Txt>
          </View>
          <View style={{ marginTop: space[2] }}>
            <FigureText>{item.value}</FigureText>
          </View>
        </View>
      ))}
    </View>
  );
}

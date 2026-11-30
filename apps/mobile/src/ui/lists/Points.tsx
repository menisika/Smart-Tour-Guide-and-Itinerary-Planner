import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { ruleAbove } from './ListTitle';

/**
 * A few plain statements, each with its sign (design/system/parts/lists.js,
 * `points`): what a decision takes away, what a page keeps. None is a control.
 */
export function Points({
  items,
}: {
  readonly items: readonly { readonly icon: IconName; readonly text: string }[];
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View role="list">
      {items.map((item, i) => (
        <View
          key={item.text}
          role="listitem"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: space[12],
              paddingVertical: space[8],
            },
            ruleAbove(theme, i === 0),
          ]}
        >
          <View style={{ top: 1 }}>
            <Icon name={item.icon} tone="ink2" size={20} />
          </View>
          <Txt type="body" style={{ flex: 1, minWidth: 0 }}>
            {item.text}
          </Txt>
        </View>
      ))}
    </View>
  );
}

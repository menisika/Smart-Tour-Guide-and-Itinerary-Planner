import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { weight } from '../layout/face';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

/** The measures of the system's own bar (design/system/css/platform.css). */
const IOS = { side: 22, bottom: 26, key: 54, mark: 26, chosen: 0.09, between: 1 } as const;
const ANDROID = { key: 56, mark: 32, pill: 16 } as const;
const MARK_WIDTH = 64;

export interface Destination {
  readonly label: string;
  readonly icon: IconName;
}

/**
 * The bar of destinations. On iOS a capsule of glass that floats over the
 * content; on Android the navigation bar of Material 3, attached to the
 * bottom edge, the chosen destination in a pill behind its icon. It is a list
 * of tabs: the chosen one is said as chosen, and drawn heavier as well as
 * filled. Which destinations there are is settled with the screens (D-03).
 */
export function Tabs({
  label,
  items,
  chosen,
  onChoose,
}: {
  /** The name of the bar, for a screen reader. */
  readonly label: string;
  readonly items: readonly Destination[];
  readonly chosen: number;
  readonly onChoose?: (index: number) => void;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';

  const keys = items.map((item, index) => {
    const on = index === chosen;
    return (
      <Touch
        key={item.label}
        role="tab"
        aria-selected={on}
        {...(onChoose === undefined
          ? {}
          : {
              onPress: () => {
                onChoose(index);
              },
            })}
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: android ? space[4] : IOS.between,
          minHeight: android ? ANDROID.key : IOS.key,
          borderRadius: android ? 0 : theme.radius.full,
          backgroundColor: on && !android ? withAlpha(theme.color.ink, IOS.chosen) : 'transparent',
        }}
      >
        <View
          style={{
            width: MARK_WIDTH,
            height: android ? ANDROID.mark : IOS.mark,
            borderRadius: ANDROID.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: on && android ? theme.color.okTint : 'transparent',
          }}
        >
          <Icon name={item.icon} tone={on ? 'ink' : 'ink2'} />
        </View>
        <Txt type="tab" tone={on ? 'ink' : 'ink2'} style={on ? weight(700) : null}>
          {item.label}
        </Txt>
      </Touch>
    );
  });

  if (android) {
    return (
      <View
        role="tablist"
        aria-label={label}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          flexDirection: 'row',
          paddingTop: space[12],
          paddingHorizontal: space[8],
          paddingBottom: space[32],
          backgroundColor: theme.color.mdSurfaceHigh,
        }}
      >
        {keys}
      </View>
    );
  }
  return (
    <Pane
      role="tablist"
      aria-label={label}
      kind="regular"
      corner="full"
      style={{
        position: 'absolute',
        left: IOS.side,
        right: IOS.side,
        bottom: IOS.bottom,
        flexDirection: 'row',
        padding: space[4],
      }}
    >
      {keys}
    </Pane>
  );
}

import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { weight } from '../layout/face';
import { Raised } from '../layout/Raised';
import { useTheme } from '../theme/theme';

/** The measures of the menu that belong to no scale (design/system/css/sheets.css). */
const WIDTH = 272;
const CORNER_IOS = 26;
const ROW_CORNER_IOS = 20;
const ICON = 22;

export interface MenuItem {
  readonly icon: IconName;
  readonly label: string;
  /** What follows from it, where that helps. */
  readonly note?: string;
  /** `danger` cannot be taken back and stands apart in red; `off` cannot be chosen now. */
  readonly is?: 'danger' | 'off';
  readonly onPress?: () => void;
}

/** A row of the menu, or a rule between groups of rows. */
export type MenuEntry = MenuItem | 'rule';

/**
 * A menu of what can be done now, from the control "more"
 * (design/system/parts/sheets.js, `menu`). Each row is a full target with an
 * icon and, where it helps, a line saying what follows.
 */
export function Menu({
  label,
  items,
  style,
}: {
  /** The name of the menu: the name of the control that opened it. */
  readonly label: string;
  readonly items: readonly MenuEntry[];
  readonly style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  return (
    <Raised
      role="menu"
      aria-label={label}
      corner="m"
      cornerAndroid="xs"
      style={[
        {
          width: WIDTH,
          maxWidth: '100%',
          padding: android ? 0 : space[6],
          paddingVertical: android ? space[8] : space[6],
        },
        android ? null : { borderRadius: CORNER_IOS },
        style,
      ]}
    >
      {items.map((item, index) =>
        item === 'rule' ? (
          <View
            key={`rule-${index}`}
            aria-hidden
            style={{
              height: 0.5,
              marginVertical: space[4],
              marginHorizontal: space[12],
              backgroundColor: theme.color.rule,
            }}
          />
        ) : (
          <Touch
            key={item.label}
            role="menuitem"
            aria-disabled={item.is === 'off'}
            {...(item.onPress === undefined ? {} : { onPress: item.onPress })}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[12],
              minHeight: theme.size.control,
              paddingVertical: space[6],
              paddingHorizontal: android ? space[16] : space[12],
              borderRadius: android ? 0 : ROW_CORNER_IOS,
            }}
          >
            <Icon
              name={item.icon}
              size={ICON}
              tone={item.is === 'danger' ? 'stop' : item.is === 'off' ? 'ink2' : 'ink'}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt
                type="body"
                tone={item.is === 'danger' ? 'stop' : item.is === 'off' ? 'ink2' : 'ink'}
              >
                {item.label}
              </Txt>
              {item.note === undefined ? null : (
                <Txt type="caption" tone="ink2" style={weight(500)}>
                  {item.note}
                </Txt>
              )}
            </View>
          </Touch>
        ),
      )}
    </Raised>
  );
}

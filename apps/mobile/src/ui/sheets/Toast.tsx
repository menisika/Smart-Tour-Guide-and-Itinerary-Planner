import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { Action } from '../controls/Action';
import type { IconName } from '../icons.generated';
import { weight } from '../layout/face';
import { Raised } from '../layout/Raised';
import { useTheme } from '../theme/theme';

const CORNER_IOS = 26;
const ICON = 20;

/**
 * A note that comes and goes by itself: what has just changed, and the way to
 * take it back (design/system/parts/sheets.js, `toast`). A screen reader
 * hears it as a status, without moving there.
 */
export function Toast({
  lead,
  rest,
  icon = 'check',
  undo,
  onUndo,
  style,
}: {
  readonly lead: string;
  readonly rest?: string;
  readonly icon?: IconName;
  /** The words of the action that takes the change back. */
  readonly undo?: string;
  readonly onUndo?: () => void;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  return (
    <Raised
      role="status"
      corner="m"
      cornerAndroid="xs"
      level="md3"
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[10],
          minHeight: theme.size.control,
          paddingVertical: space[8],
          paddingRight: space[8],
          paddingLeft: space[16],
        },
        android ? null : { borderRadius: CORNER_IOS },
        style,
      ]}
    >
      <Icon name={icon} size={ICON} tone="accentInk" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="labelStrong">{lead}</Txt>
        {rest === undefined ? null : (
          <Txt type="label" style={weight(500)}>
            {rest}
          </Txt>
        )}
      </View>
      {undo === undefined ? null : (
        <Action label={undo} kind="plain" {...(onUndo === undefined ? {} : { onPress: onUndo })} />
      )}
    </Raised>
  );
}

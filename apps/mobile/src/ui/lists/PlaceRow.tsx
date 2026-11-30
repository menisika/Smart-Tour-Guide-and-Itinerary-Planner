import { View, type ImageSourcePropType } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { Thumb } from '../route/Thumb';
import { useTheme } from '../theme/theme';
import { ruleAbove } from './ListTitle';

export interface PlaceRowProps {
  readonly order: number;
  readonly name: string;
  /** The line of time under the name: "14:13 · 8 min at the place". */
  readonly time: string;
  readonly kind: string;
  readonly photo?: ImageSourcePropType | undefined;
  /** The words of the three keys; each key names the Place it acts on. */
  readonly moveUp: string;
  readonly moveDown: string;
  readonly remove: string;
  /** The first Place cannot move up, the last cannot move down. */
  readonly first?: boolean;
  readonly last?: boolean;
  readonly onMoveUp?: () => void;
  readonly onMoveDown?: () => void;
  readonly onRemove?: () => void;
}

const NUMBER = 20;

function Key({
  icon,
  label,
  disabled,
  onPress,
  tight,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: (() => void) | undefined;
  readonly tight: boolean;
}) {
  const theme = useTheme();
  return (
    <Touch
      accessibilityLabel={label}
      disabled={disabled}
      aria-disabled={disabled}
      {...(onPress === undefined ? {} : { onPress })}
      style={{
        width: theme.size.target,
        height: theme.size.target,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: tight ? -theme.space[8] : 0,
      }}
    >
      <Icon name={icon} tone="ink2" size={20} />
    </Touch>
  );
}

/**
 * A Place of a Route being edited (design/system/parts/lists.js,
 * `placeRow`). It can be moved by dragging, and by the two keys that do the
 * same (WCAG 2.2, 2.5.7). Its number stands on the corner of its picture, so
 * the name has the width of the row.
 */
export function PlaceRow({
  order,
  name,
  time,
  kind,
  photo,
  moveUp,
  moveDown,
  remove,
  first = false,
  last = false,
  onMoveUp,
  onMoveDown,
  onRemove,
}: PlaceRowProps) {
  const theme = useTheme();
  const { color, space } = theme;
  return (
    <View
      role="listitem"
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[8],
          minHeight: 64,
          paddingVertical: space[8],
        },
        ruleAbove(theme, first),
      ]}
    >
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: space[4],
          zIndex: 1,
          width: NUMBER,
          height: NUMBER,
          borderRadius: theme.radius.full,
          backgroundColor: color.ink,
          boxShadow: `0 0 0 2px ${color.surface}`,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Txt type="numeral" tone="surface">
          {order}
        </Txt>
      </View>
      <Thumb photo={photo} kind={kind} size={44} style={{ marginLeft: space[8] }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="row" numberOfLines={2}>
          {name}
        </Txt>
        <Txt type="caption" tone="ink2">
          {time}
        </Txt>
      </View>
      <Key
        icon="chevronUp"
        label={`${moveUp}: ${name}`}
        disabled={first}
        onPress={onMoveUp}
        tight={false}
      />
      <Key
        icon="chevronDown"
        label={`${moveDown}: ${name}`}
        disabled={last}
        onPress={onMoveDown}
        tight
      />
      <Key icon="trash" label={`${remove}: ${name}`} disabled={false} onPress={onRemove} tight />
    </View>
  );
}

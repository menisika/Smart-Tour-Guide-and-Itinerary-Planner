import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/** The value keeps its width as it changes (`min-width: 3.4em` of design/system/css/controls.css). */
const VALUE_EMS = 3.4;

export interface StepperProps {
  /** What is stepped; it names the group for a screen reader. */
  readonly name: string;
  /** A line under the name: the size of a step. */
  readonly note?: string;
  readonly value: string;
  /** What a screen reader says of each key. */
  readonly less: string;
  readonly more: string;
  /** A key without its step is there and cannot be pressed: the value is at its bound. */
  readonly onLess?: (() => void) | undefined;
  readonly onMore?: (() => void) | undefined;
}

/**
 * A number that is stepped: two keys, never a wheel or a drag alone
 * (design/system/parts/controls.js, `stepper`). The value is told to a screen
 * reader as it changes, and a key at a bound cannot be pressed.
 */
export function Stepper({ name, note, value, less, more, onLess, onMore }: StepperProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const side = theme.size.control;
  const clock = theme.text('clockM');

  const key = (icon: IconName, label: string, onPress: (() => void) | undefined) => (
    <Touch
      accessibilityLabel={label}
      disabled={onPress === undefined}
      onPress={onPress}
      style={{
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.surface2,
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
      }}
    >
      <Icon name={icon} />
    </Touch>
  );

  return (
    <View
      role="group"
      aria-label={name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[12] }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="body">{name}</Txt>
        {note === undefined ? null : (
          <Txt type="caption" tone="ink2">
            {note}
          </Txt>
        )}
      </View>
      {key('minus', less, onLess)}
      <Txt
        type="clockM"
        centred
        numberOfLines={1}
        aria-live="polite"
        style={{ minWidth: (clock.fontSize ?? 0) * VALUE_EMS }}
      >
        {value}
      </Txt>
      {key('plus', more, onMore)}
    </View>
  );
}

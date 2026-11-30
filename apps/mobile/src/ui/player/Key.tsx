import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/** The side of the icon on the main key of the full player. */
const MAIN_ICON = 28;

export interface KeyProps {
  /** What a screen reader says: a key is an icon or a short sign. */
  readonly label: string;
  readonly icon?: IconName;
  /** A sign in place of an icon, as "1×". */
  readonly sign?: string;
  /** The one prominent key: tinted glass. `main` is the full player's, larger; `tint` keeps the size of a key. */
  readonly kind?: 'plain' | 'main' | 'tint';
  readonly disabled?: boolean;
  readonly onPress?: () => void;
}

/** A round key of the player (css/player.css, `.tt-keys button`). */
export function Key({ label, icon, sign, kind = 'plain', disabled = false, onPress }: KeyProps) {
  const theme = useTheme();
  const side = kind === 'main' ? theme.size.keyMain : theme.size.key;
  const face = {
    width: side,
    height: side,
    alignItems: 'center',
    justifyContent: 'center',
  } as const;
  const tinted = kind !== 'plain';
  const inside =
    icon === undefined ? (
      <Txt type="bodyStrong" aria-hidden>
        {sign}
      </Txt>
    ) : (
      <KeyIcon
        name={icon}
        tone={tinted ? 'onAccent' : 'ink'}
        size={kind === 'main' ? MAIN_ICON : theme.size.icon}
      />
    );

  return (
    <Touch
      accessibilityLabel={label}
      disabled={disabled}
      aria-disabled={disabled}
      {...(onPress === undefined ? {} : { onPress })}
      style={{ borderRadius: theme.radius.full, alignItems: 'center', justifyContent: 'center' }}
    >
      {tinted ? (
        <Pane kind="tint" corner="full" style={face}>
          {inside}
        </Pane>
      ) : (
        <View style={face}>{inside}</View>
      )}
    </Touch>
  );
}

/**
 * The icon of a key. "Next" is a solid triangle and a bar in the design; the
 * generated drawing loses the fill its outline sets, so the key draws it here.
 */
function KeyIcon({
  name,
  tone,
  size,
}: {
  readonly name: IconName;
  readonly tone: 'ink' | 'onAccent';
  readonly size: number;
}) {
  const theme = useTheme();
  if (name !== 'next') return <Icon name={name} tone={tone} size={size} />;
  const colour = theme.color[tone];
  return (
    <Svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke={colour}
      strokeWidth={theme.iconStroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M5.5 5.5v13l10-6.5-10-6.5Z" fill={colour} />
      <Path d="M19 5v14" fill="none" />
    </Svg>
  );
}

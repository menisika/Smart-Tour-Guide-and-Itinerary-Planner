import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import type { ColorRole } from '../tokens.generated';

/** The drawn chip is smaller than the control around it (design/system/css/controls.css). */
const CHIP_HEIGHT = 34;
const MARK_SIDE = 15;

/** How a chip is drawn: plain, filled (on, or liked), or outlined and struck through (disliked). */
export type ChipLook = 'plain' | 'filled' | 'struck';

const INK: Record<ChipLook, ColorRole> = { plain: 'ink', filled: 'surface', struck: 'ink2' };

/**
 * What a chip draws inside its full target: its shape, the sign before its
 * words that says its state without colour, the sign of what the chip is
 * where one saves reading the words, and the words. Shared by a chip and a
 * theme of the Profile.
 */
export function ChipFace({
  label,
  look,
  mark,
  icon,
}: {
  readonly label: string;
  readonly look: ChipLook;
  readonly mark?: IconName | undefined;
  /** The sign of what the chip is: it stays as the state changes, in the ink of the words. */
  readonly icon?: IconName | undefined;
}) {
  const theme = useTheme();
  const { color } = theme;
  const android = theme.system === 'android';
  const tone = INK[look];
  const edge =
    look === 'filled'
      ? undefined
      : look === 'struck'
        ? `inset 0 0 0 1.5px ${color.ink3}`
        : theme.scheme === 'sun'
          ? `inset 0 0 0 1.5px ${color.ink}`
          : android
            ? `inset 0 0 0 1px ${color.ink3}`
            : undefined;

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space[6],
        minHeight: theme.scaled(CHIP_HEIGHT, 'label'),
        paddingVertical: theme.space[4],
        paddingHorizontal: theme.space[12],
        borderRadius: theme.radius.chip,
        backgroundColor:
          look === 'filled'
            ? color.ink
            : look === 'plain' && !android
              ? color.surface2
              : 'transparent',
        ...(edge === undefined ? {} : { boxShadow: edge }),
      }}
    >
      {mark === undefined ? null : (
        <Icon name={mark} tone={tone} size={theme.scaled(MARK_SIDE, 'label')} />
      )}
      {icon === undefined ? null : (
        <Icon name={icon} tone={tone} size={theme.scaled(MARK_SIDE, 'label')} />
      )}
      <Txt
        type="label"
        tone={tone}
        style={look === 'struck' ? { textDecorationLine: 'line-through' } : null}
      >
        {label}
      </Txt>
    </View>
  );
}

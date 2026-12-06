import { Touch } from '../base/Touch';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { ChipFace } from './ChipFace';

/** How a theme of the Profile stands: liked, neutral or disliked (PRF-2). */
export type TasteValue = 'like' | 'neutral' | 'dislike';

export interface TasteProps {
  readonly label: string;
  readonly value: TasteValue;
  /** What a screen reader says of each of the three, after the name of the theme. */
  readonly say: Readonly<Record<TasteValue, string>>;
  /** The sign of the theme, before its name: it stays whichever of the three it is. */
  readonly icon?: IconName;
  /** A tap goes to the next of the three. */
  readonly onPress?: () => void;
}

/**
 * A theme of the Profile (design/system/parts/controls.js, `taste`). Each of
 * the three has its own sign, so that none is told by colour alone: a tick,
 * nothing, a stroke through the word.
 */
export function Taste({ label, value, say, icon, onPress }: TasteProps) {
  const theme = useTheme();
  return (
    <Touch
      accessibilityLabel={`${label}: ${say[value]}`}
      onPress={onPress}
      style={{ justifyContent: 'center', borderRadius: theme.radius.chip }}
    >
      <ChipFace
        label={label}
        look={value === 'like' ? 'filled' : value === 'dislike' ? 'struck' : 'plain'}
        mark={value === 'like' ? 'check' : value === 'dislike' ? 'minus' : undefined}
        icon={icon}
      />
    </Touch>
  );
}

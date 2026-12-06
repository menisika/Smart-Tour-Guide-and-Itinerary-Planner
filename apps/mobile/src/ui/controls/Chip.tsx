import { Touch } from '../base/Touch';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { ChipFace } from './ChipFace';

export interface ChipProps {
  readonly label: string;
  /** On is said by a tick as well as by the fill. */
  readonly on: boolean;
  /** The sign of what the chip is, before its words. */
  readonly icon?: IconName;
  readonly onPress?: () => void;
}

/**
 * A chip that is on or off (design/system/parts/controls.js, `chip`). The
 * control is a full target; the chip is drawn smaller inside it.
 */
export function Chip({ label, on, icon, onPress }: ChipProps) {
  const theme = useTheme();
  return (
    <Touch
      aria-pressed={on}
      onPress={onPress}
      style={{ justifyContent: 'center', borderRadius: theme.radius.chip }}
    >
      <ChipFace
        label={label}
        look={on ? 'filled' : 'plain'}
        mark={on ? 'check' : undefined}
        icon={icon}
      />
    </Touch>
  );
}

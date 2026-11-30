import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Touch, type ShownState } from '../base/Touch';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

export interface RoundControlProps {
  readonly icon: IconName;
  /** What a screen reader says: the control is only an icon. */
  readonly label: string;
  /** Clear glass over the map; regular glass where it stands over a photograph. */
  readonly glass?: 'clear' | 'regular';
  readonly onPress?: () => void;
  /** For the components page. */
  readonly shown?: ShownState;
}

/** A round control over the map (design/system/parts/controls.js, `round`). */
export function RoundControl({ icon, label, glass = 'clear', onPress, shown }: RoundControlProps) {
  const theme = useTheme();
  const side = theme.size.control;
  return (
    <Touch
      accessibilityLabel={label}
      onPress={onPress}
      shown={shown}
      style={{ borderRadius: theme.radius.full }}
    >
      <Pane
        kind={glass}
        corner="full"
        style={{ width: side, height: side, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name={icon} />
      </Pane>
    </Touch>
  );
}

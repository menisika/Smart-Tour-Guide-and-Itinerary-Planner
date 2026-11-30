import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Touch } from '../base/Touch';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

export interface RoundGroupItem {
  readonly icon: IconName;
  /** What a screen reader says: each control is only an icon. */
  readonly label: string;
  readonly onPress?: () => void;
}

/** Round controls joined into one capsule of clear glass (design/system/parts/controls.js, `group`). */
export function RoundGroup({ items }: { readonly items: readonly RoundGroupItem[] }) {
  const theme = useTheme();
  const side = theme.size.control;
  return (
    <Pane kind="clear" corner="full" style={{ flexDirection: 'row', height: side }}>
      {items.map((item) => (
        <Touch
          key={item.label}
          accessibilityLabel={item.label}
          onPress={item.onPress}
          style={{
            width: side,
            height: side,
            borderRadius: theme.radius.full,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={item.icon} />
        </Touch>
      ))}
    </Pane>
  );
}

import { View, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Spinner } from '../base/Spinner';
import { Touch, type ShownState } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import type { ColorRole } from '../tokens.generated';

/**
 * - `main` — the prominent action: one to a screen, at the bottom, where a thumb is;
 * - `second` — what stands beside it, with a value under its name;
 * - `danger` — what cannot be taken back;
 * - `plain`, `plainDanger` — a quiet action: words, with no pane behind them.
 */
export type ActionKind = 'main' | 'second' | 'danger' | 'plain' | 'plainDanger';

export interface ActionProps {
  readonly label: string;
  readonly kind?: ActionKind;
  readonly icon?: IconName;
  /** A value under the name: what the action makes, or what it is now. */
  readonly value?: string;
  /** The action is being carried out: its icon turns, and `label` says what is being done. */
  readonly busy?: boolean;
  /** The action cannot be taken now; it keeps its place and its words. */
  readonly disabled?: boolean;
  readonly onPress?: () => void;
  /** For the components page. */
  readonly shown?: ShownState;
}

const INK: Record<ActionKind, ColorRole> = {
  main: 'onAccent',
  second: 'ink',
  danger: 'onStop',
  plain: 'accentInk',
  plainDanger: 'stop',
};

/** An action (design/system/parts/controls.js, `action`). */
export function Action({
  label,
  kind = 'main',
  icon,
  value,
  busy = false,
  disabled = false,
  onPress,
  shown,
}: ActionProps) {
  const theme = useTheme();
  const { space } = theme;
  const tone = INK[kind];
  const quiet = kind === 'plain' || kind === 'plainDanger';
  const second = kind === 'second';
  const corner = quiet ? theme.radius.s : theme.radius.action;

  const row: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: second ? 'flex-start' : 'center',
    gap: space[8],
    minHeight: quiet ? theme.size.control : theme.size.action,
    paddingVertical: space[8],
    paddingLeft: second ? space[12] : quiet ? space[12] : space[20],
    paddingRight: second ? space[16] : quiet ? space[12] : space[20],
    borderRadius: corner,
  };

  const lead = busy ? (
    <Spinner tone={tone} />
  ) : icon === undefined ? null : (
    <Icon name={icon} tone={tone} size={second ? theme.size.icon : 19} />
  );

  const words =
    value === undefined ? (
      <Txt type={quiet ? 'bodyStrong' : second ? 'body' : 'action'} tone={tone} centred={!second}>
        {label}
      </Txt>
    ) : (
      <View style={{ flexShrink: 1 }}>
        <Txt type="bodyStrong" tone={tone}>
          {label}
        </Txt>
        {/* On a pane of colour the value is in the ink of the action, never grey. */}
        <Txt type="caption" tone={second ? 'ink2' : tone}>
          {value}
        </Txt>
      </View>
    );

  const inside = (
    <>
      {lead}
      {words}
    </>
  );

  return (
    <Touch
      // A busy action keeps its strength and takes no second press.
      onPress={busy ? undefined : onPress}
      disabled={disabled}
      shown={shown}
      aria-busy={busy}
      aria-disabled={disabled}
      style={[{ borderRadius: corner }, second || quiet ? null : { flex: 1 }]}
    >
      {kind === 'main' || kind === 'second' ? (
        <Pane kind={kind === 'main' ? 'tint' : 'regular'} corner="action" style={row}>
          {inside}
        </Pane>
      ) : (
        <View
          style={[
            row,
            kind === 'danger'
              ? { backgroundColor: theme.color.stopFill, boxShadow: theme.lift.md1 }
              : null,
          ]}
        >
          {inside}
        </View>
      )}
    </Touch>
  );
}

import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';
import type { ColorRole } from '../tokens.generated';

const ICON_SIDE = 22;
const BAR = { height: 6, strength: 0.16 } as const;

/** Not on the device, coming, on the device, failed its check (OUT-14). */
export type PackState = 'none' | 'loading' | 'ready' | 'failed';

const ICON: Record<PackState, IconName> = {
  none: 'pack',
  loading: 'download',
  ready: 'check',
  failed: 'alert',
};
const SIGN: Record<PackState, ColorRole> = {
  none: 'ink',
  loading: 'ink',
  ready: 'accentInk',
  failed: 'stop',
};

export interface PackStatusProps {
  readonly state: PackState;
  /** The name of the Route Pack. */
  readonly name: string;
  /** The one plain status: its size, how much has come, that it works, that it failed. */
  readonly status: string;
  /** The one thing to do now: download, pause, download again. */
  readonly action?: string;
  readonly onAction?: () => void;
  /** While it is coming: how much has come, of how much. */
  readonly done?: number;
  readonly total?: number;
}

/**
 * The Route Pack, one plain status at a time (OUT-14;
 * design/system/parts/states.js, `pack`).
 */
export function PackStatus({
  state,
  name,
  status,
  action,
  onAction,
  done = 0,
  total = 0,
}: PackStatusProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const failed = state === 'failed';
  const share = total > 0 ? Math.min(1, done / total) : 0;

  return (
    <View
      style={{
        paddingVertical: space[12],
        paddingHorizontal: space[16],
        borderRadius: theme.radius.card,
        backgroundColor: color.surface2,
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[10],
          minHeight: theme.size.target,
        }}
      >
        <Icon name={ICON[state]} tone={SIGN[state]} size={ICON_SIDE} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt type="bodyStrong">{name}</Txt>
          <Txt type="caption" tone={failed ? 'stop' : 'ink2'}>
            {status}
          </Txt>
        </View>
        {action === undefined ? null : (
          <Touch
            onPress={onAction}
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: space[12],
              borderRadius: theme.radius.full,
            }}
          >
            <Txt type="labelStrong" tone="accentInk">
              {action}
            </Txt>
          </Touch>
        )}
      </View>
      {state === 'loading' ? (
        <View
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-label={name}
          style={{
            height: BAR.height,
            marginTop: space[4],
            marginBottom: space[6],
            borderRadius: BAR.height / 2,
            overflow: 'hidden',
            backgroundColor: withAlpha(color.ink, BAR.strength),
          }}
        >
          <View
            style={{
              width: `${(share * 100).toFixed(0)}%`,
              height: '100%',
              borderRadius: BAR.height / 2,
              backgroundColor: color.line,
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

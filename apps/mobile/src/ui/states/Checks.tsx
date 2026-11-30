import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/** The disc of a line (design/system/css/states.css). */
const DISC = 28;
const SIGN = 16;

export interface Check {
  readonly label: string;
  /** What is so: that it is in place, or why it is missing. */
  readonly note: string;
  readonly ok: boolean;
  /** The way out of what is missing. */
  readonly action?: string;
  readonly onAction?: () => void;
}

/**
 * What has to be in place before something can begin
 * (design/system/parts/states.js, `checks`): each line is there or missing,
 * in words, and what is missing has its way out beside it.
 */
export function Checks({ items }: { readonly items: readonly Check[] }) {
  const theme = useTheme();
  const { color, space } = theme;
  return (
    <View role="list">
      {items.map((item, index) => (
        <View
          key={item.label}
          role="listitem"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[12],
              minHeight: theme.size.action,
              paddingVertical: space[8],
            },
            index > 0 ? { boxShadow: `inset 0 0.5px 0 ${color.rule}` } : null,
          ]}
        >
          <View
            style={{
              width: DISC,
              height: DISC,
              borderRadius: theme.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: item.ok ? color.okTint : color.stopTint,
            }}
          >
            <Icon
              name={item.ok ? 'check' : 'alert'}
              tone={item.ok ? 'accentInk' : 'stop'}
              size={SIGN}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt type="row">{item.label}</Txt>
            <Txt type="caption" tone={item.ok ? 'ink2' : 'stop'}>
              {item.note}
            </Txt>
          </View>
          {item.action === undefined ? null : (
            <Touch
              onPress={item.onAction}
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: space[12],
                borderRadius: theme.radius.full,
                backgroundColor: color.surface2,
              }}
            >
              <Txt type="labelStrong" tone="accentInk">
                {item.action}
              </Txt>
            </Touch>
          )}
        </View>
      ))}
    </View>
  );
}

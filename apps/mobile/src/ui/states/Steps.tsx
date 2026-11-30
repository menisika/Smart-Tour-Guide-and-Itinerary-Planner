import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Spinner } from '../base/Spinner';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/** The measures of a step (design/system/css/states.css). */
const ROW = 34;
const DISC = 22;
const TICK = 14;
const RING = 2;

export interface StepsProps {
  readonly labels: readonly string[];
  /** The index of the step under way; those before it are done. */
  readonly now: number;
}

/**
 * The steps of something being made, said one by one
 * (design/system/parts/states.js, `steps`): done ones ticked, the one under
 * way turning, the rest an empty ring.
 */
export function Steps({ labels, now }: StepsProps) {
  const theme = useTheme();
  const { color, space } = theme;
  return (
    <View role="list" style={{ alignSelf: 'stretch', marginTop: space[16] }}>
      {labels.map((label, index) => {
        const done = index < now;
        const current = index === now;
        return (
          <View
            key={label}
            role="listitem"
            {...(current ? { 'aria-current': 'step' as const } : {})}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[10],
              minHeight: theme.scaled(ROW, 'body'),
            }}
          >
            <View
              aria-hidden
              style={{
                width: DISC,
                height: DISC,
                borderRadius: theme.radius.full,
                alignItems: 'center',
                justifyContent: 'center',
                ...(done
                  ? { backgroundColor: color.line }
                  : current
                    ? {}
                    : { boxShadow: `inset 0 0 0 ${RING}px ${color.ink3}` }),
              }}
            >
              {done ? <Icon name="check" tone="marker" size={TICK} /> : null}
              {current ? <Spinner /> : null}
            </View>
            <Txt
              type={current ? 'bodyStrong' : 'body'}
              tone={done || current ? 'ink' : 'ink2'}
              style={{ flex: 1 }}
            >
              {label}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

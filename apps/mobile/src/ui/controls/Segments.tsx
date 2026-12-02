import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/** The track around the segments on iOS (design/system/css/controls.css). */
const TRACK_INSET = 3;
const ICON_SIDE = 16;

export interface Segment {
  readonly label: string;
  readonly icon?: IconName;
}

export interface SegmentsProps {
  /** What is being chosen: the name of the group for a screen reader. */
  readonly name: string;
  readonly items: readonly Segment[];
  /** The index of the chosen segment. */
  readonly chosen: number;
  readonly onChoose?: (index: number) => void;
}

/**
 * A choice of a few, all in sight (design/system/parts/controls.js,
 * `segments`). iOS: a thumb on a track. Android: the segmented buttons of
 * Material 3, the chosen one tinted and ticked.
 */
export function Segments({ name, items, chosen, onChoose }: SegmentsProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const android = theme.system === 'android';
  const full = theme.radius.full;

  return (
    <View
      role="radiogroup"
      aria-label={name}
      style={
        android
          ? {
              flexDirection: 'row',
              borderRadius: full,
              overflow: 'hidden',
              boxShadow: `inset 0 0 0 1px ${color.ink3}`,
            }
          : {
              flexDirection: 'row',
              borderRadius: full,
              backgroundColor: color.surface2,
              borderWidth: TRACK_INSET,
              borderColor: color.surface2,
            }
      }
    >
      {items.map((item, index) => {
        const on = index === chosen;
        const last = index === items.length - 1;
        const tone = on ? 'ink' : 'ink2';
        return (
          <Touch
            key={item.label}
            role="radio"
            aria-checked={on}
            onPress={
              onChoose === undefined
                ? undefined
                : () => {
                    onChoose(index);
                  }
            }
            style={[
              {
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: space[6],
                paddingVertical: space[4],
                paddingHorizontal: space[12],
                borderRadius: android ? 0 : full,
              },
              android && !last ? { boxShadow: `inset -1px 0 0 ${color.ink3}` } : null,
              on
                ? android
                  ? { backgroundColor: color.okTint }
                  : { backgroundColor: color.surface, boxShadow: theme.lift.thumb }
                : null,
            ]}
          >
            {on && android ? <Icon name="check" tone={tone} size={ICON_SIDE} /> : null}
            {item.icon === undefined ? null : (
              <Icon name={item.icon} tone={tone} size={ICON_SIDE} />
            )}
            {/* Centred, so that a label of two lines stands as its neighbours of one do. */}
            <Txt type={on ? 'labelStrong' : 'label'} tone={tone} centred>
              {item.label}
            </Txt>
          </Touch>
        );
      })}
    </View>
  );
}

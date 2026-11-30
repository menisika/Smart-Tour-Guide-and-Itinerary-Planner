import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

const ICON_SIDE = 20;

export type LikedValue = 'like' | 'dislike' | '';

export interface LikedProps {
  /** The question: the name of the group for a screen reader. */
  readonly name: string;
  readonly value: LikedValue;
  /** The words on the two keys. */
  readonly labels: { readonly like: string; readonly dislike: string };
  readonly onChoose?: (value: LikedValue) => void;
}

/**
 * "Liked" or "did not like", for a Story (FBK-2; design/system/parts/controls.js,
 * `liked`): two keys with words, never required. A second press on the chosen
 * key takes the answer back.
 */
export function Liked({ name, value, labels, onChoose }: LikedProps) {
  const theme = useTheme();
  const { color, space } = theme;

  const key = (which: 'like' | 'dislike') => {
    const on = value === which;
    const tone = on ? 'surface' : 'ink';
    return (
      <Touch
        aria-pressed={on}
        onPress={
          onChoose === undefined
            ? undefined
            : () => {
                onChoose(on ? '' : which);
              }
        }
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[8],
          minHeight: theme.size.control,
          paddingVertical: space[6],
          paddingHorizontal: space[12],
          borderRadius: theme.radius.action,
          backgroundColor: on ? color.ink : color.surface2,
          ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
        }}
      >
        <Icon name={which} tone={tone} size={ICON_SIDE} />
        <Txt type="labelStrong" tone={tone}>
          {labels[which]}
        </Txt>
      </Touch>
    );
  };

  return (
    <View role="group" aria-label={name} style={{ flexDirection: 'row', gap: space[8] }}>
      {key('like')}
      {key('dislike')}
    </View>
  );
}

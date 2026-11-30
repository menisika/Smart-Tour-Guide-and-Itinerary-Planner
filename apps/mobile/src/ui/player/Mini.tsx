import { View } from 'react-native';

import { Pane } from '../base/Pane';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { Key } from './Key';
import { weighted } from './type';

/** The least height of the folded player. */
const MINI_HEIGHT = 64;
/** The line along its foot that says how far the Story has got. */
const PLAYED_HEIGHT = 3;

export interface MiniPlayerProps {
  /** "0:18 / 0:38". */
  readonly times: string;
  /** The Place the Story is about. */
  readonly name: string;
  /** How much of the Story is played, from 0 to 1. */
  readonly played: number;
  readonly playing: boolean;
  readonly labels: { readonly back10: string; readonly play: string; readonly pause: string };
  readonly onBack10?: () => void;
  readonly onToggle?: () => void;
}

/** The player folded to one row, for a screen that is about something else (parts/story.js, `mini`). */
export function MiniPlayer({
  times,
  name,
  played,
  playing,
  labels,
  onBack10,
  onToggle,
}: MiniPlayerProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';

  return (
    <Pane
      kind="regular"
      corner={android ? 'card' : 'full'}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[10],
          minHeight: MINI_HEIGHT,
          paddingVertical: space[8],
          paddingRight: space[8],
          paddingLeft: space[16],
          overflow: 'hidden',
        },
        android ? { backgroundColor: theme.color.mdSurfaceHigh } : null,
      ]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="micro" tone="ink2">
          {times}
        </Txt>
        <Txt type="body" numberOfLines={1} style={weighted(theme, 'body', 'row')}>
          {name}
        </Txt>
      </View>
      <Key
        label={labels.back10}
        icon="back10"
        {...(onBack10 === undefined ? {} : { onPress: onBack10 })}
      />
      <Key
        kind="tint"
        label={playing ? labels.pause : labels.play}
        icon={playing ? 'pause' : 'play'}
        {...(onToggle === undefined ? {} : { onPress: onToggle })}
      />
      <View
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          height: PLAYED_HEIGHT,
          width: `${Math.min(1, Math.max(0, played)) * 100}%` as const,
          backgroundColor: theme.color.line,
        }}
      />
    </Pane>
  );
}

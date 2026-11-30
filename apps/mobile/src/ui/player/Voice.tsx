import { useEffect, useState } from 'react';
import { Animated, Platform, View } from 'react-native';

import { Txt } from '../base/Txt';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

const BARS = 44;
/** The bars are this high; the control around them is a full target. */
const BARS_HEIGHT = 28;
const LIVE_LOW = 0.35;

/** A fixed, uneven outline: speech, not a pattern redrawn on every load. */
const LEVELS = Array.from(
  { length: BARS },
  (_, i) => 0.28 + 0.72 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.61 + 1)),
);

export interface VoiceProps {
  /** Seconds spoken so far, and the length of the Story. */
  readonly elapsed: number;
  readonly total: number;
  /** "0:18", "0:38": the two times as they are written. */
  readonly elapsedText: string;
  readonly totalText: string;
  /** What a screen reader calls the control. */
  readonly label: string;
  /** The voice is playing: the bar under the playhead is alive. */
  readonly playing: boolean;
  /** Moves the Story by `seconds`, forward or back, as a screen reader's swipe does. */
  readonly onSeek?: (seconds: number) => void;
}

const STEP_SECONDS = 10;

/** The voice as bars: the played part in the colour of the line, one bar alive (parts/story.js, `voice`). */
export function Voice({
  elapsed,
  total,
  elapsedText,
  totalText,
  label,
  playing,
  onSeek,
}: VoiceProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const played = Math.round((elapsed / total) * BARS);
  const rest = theme.scheme === 'sun' ? color.ink3 : withAlpha(color.ink, 0.22);
  const reach = (theme.size.target - BARS_HEIGHT) / 2;

  return (
    <View
      role="slider"
      accessible
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(elapsed)}
      aria-valuetext={`${elapsedText} / ${totalText}`}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        onSeek?.(event.nativeEvent.actionName === 'increment' ? STEP_SECONDS : -STEP_SECONDS);
      }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[10],
        paddingVertical: reach,
        marginVertical: -reach,
      }}
    >
      <Txt type="caption" tone="ink2">
        {elapsedText}
      </Txt>
      <View
        aria-hidden
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[2],
          height: BARS_HEIGHT,
        }}
      >
        {LEVELS.map((level, i) =>
          i === played ? (
            <LiveBar key={i} level={level} playing={playing} />
          ) : (
            <View
              key={i}
              style={{
                flex: 1,
                height: `${Math.round(level * 100)}%` as const,
                borderRadius: 2,
                backgroundColor: i < played ? color.line : rest,
              }}
            />
          ),
        )}
      </View>
      <Txt type="caption" tone="ink2">
        {totalText}
      </Txt>
    </View>
  );
}

/** The bar under the playhead: it breathes while the voice plays, and stands still otherwise. */
function LiveBar({ level, playing }: { readonly level: number; readonly playing: boolean }) {
  const theme = useTheme();
  const [scale] = useState(() => new Animated.Value(1));
  const moving = playing && !theme.still;

  useEffect(() => {
    if (!moving) {
      scale.setValue(1);
      return undefined;
    }
    const half = theme.motion.duration.voice / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, {
          toValue: LIVE_LOW,
          duration: half,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: half,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [moving, scale, theme.motion.duration.voice]);

  return (
    <Animated.View
      style={{
        flex: 1,
        height: `${Math.round(level * 100)}%` as const,
        borderRadius: 2,
        backgroundColor: theme.color.accent,
        boxShadow: `0 0 0 1px ${theme.color.line}`,
        transform: [{ scaleY: scale }],
      }}
    />
  );
}

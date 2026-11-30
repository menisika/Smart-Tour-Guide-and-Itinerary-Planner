import { useEffect, useState } from 'react';
import { Animated, Platform } from 'react-native';

import { useTheme } from '../theme/theme';
import type { ColorRole } from '../tokens.generated';

const TURN_MS = 800;

/**
 * Something is being done. The ring turns; with "reduce motion" it stands
 * still, and the words beside it say what is being done either way.
 */
export function Spinner({
  tone = 'ink',
  size = 18,
}: {
  readonly tone?: ColorRole;
  readonly size?: number;
}) {
  const theme = useTheme();
  const [turn] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (theme.still) return undefined;
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: TURN_MS,
        // What tracks time itself moves evenly.
        easing: (t) => t,
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [theme.still, turn]);

  const colour = theme.color[tone];
  return (
    <Animated.View
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        borderWidth: 2.5,
        borderColor: colour,
        borderTopColor: 'transparent',
        opacity: 0.8,
        transform: [
          { rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
        ],
      }}
    />
  );
}

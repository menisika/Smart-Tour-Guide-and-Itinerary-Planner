import { useEffect, useId, useState } from 'react';
import { Animated, Platform, View, type DimensionValue } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

/** The measures of the shape of a chart not yet there (design/system/css/states.css). */
const BAR = 44;
const RAIL = { left: 22, width: 4, strength: 0.14 } as const;
const INDENT = 54;
const DISC = { side: 24, left: -42, top: 10, ring: 4 } as const;
const WIDTHS: readonly DimensionValue[] = ['100%', '78%', '90%'];
/** One pass of the light along a bar. */
const SHIMMER_MS = 1600;
/** The light is the page showing through the bar: 60 % of it at the crest. */
const CREST = 0.6;

function Bar({ width, pass }: { readonly width: DimensionValue; readonly pass: Animated.Value }) {
  const theme = useTheme();
  const { color, space } = theme;
  const id = useId();
  const [length, setLength] = useState(0);
  // The light is a band twice the bar long, drawn twice so that one pass follows the other.
  const tile = length * 2;

  return (
    <View
      onLayout={(event) => {
        setLength(event.nativeEvent.layout.width);
      }}
      style={{
        width,
        height: BAR,
        marginBottom: space[12],
        borderRadius: theme.radius.s,
        backgroundColor: color.surface2,
      }}
    >
      <View
        style={{
          position: 'absolute',
          left: DISC.left - DISC.ring,
          top: DISC.top - DISC.ring,
          width: DISC.side + DISC.ring * 2,
          height: DISC.side + DISC.ring * 2,
          borderRadius: theme.radius.full,
          borderWidth: DISC.ring,
          borderColor: color.surface,
          backgroundColor: color.surface2,
        }}
      />
      {length === 0 || theme.still ? null : (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            overflow: 'hidden',
            borderRadius: theme.radius.s,
          }}
        >
          <Animated.View
            style={{
              flexDirection: 'row',
              width: tile * 2,
              height: BAR,
              transform: [
                { translateX: pass.interpolate({ inputRange: [0, 1], outputRange: [0, -tile] }) },
              ],
            }}
          >
            {[0, 1].map((copy) => (
              <Svg key={copy} width={tile} height={BAR}>
                <Defs>
                  <LinearGradient id={`${id}-light`} x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0.3" stopColor={color.surface} stopOpacity={0} />
                    <Stop offset="0.5" stopColor={color.surface} stopOpacity={CREST} />
                    <Stop offset="0.7" stopColor={color.surface} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Rect width={tile} height={BAR} fill={`url(#${id}-light)`} />
              </Svg>
            ))}
          </Animated.View>
        </View>
      )}
    </View>
  );
}

/**
 * The shape of what will come: the chart of a Route not yet built
 * (design/system/parts/states.js, `skeleton`). Light passes along it while it
 * waits; with "reduce motion" it stands still.
 */
export function Skeleton() {
  const theme = useTheme();
  const [pass] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (theme.still) return undefined;
    const loop = Animated.loop(
      Animated.timing(pass, {
        toValue: 1,
        duration: SHIMMER_MS,
        // What tracks time itself moves evenly.
        easing: (t) => t,
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [pass, theme.still]);

  return (
    <View
      aria-hidden
      style={{ alignSelf: 'stretch', marginTop: theme.space[20], paddingLeft: INDENT }}
    >
      <View
        style={{
          position: 'absolute',
          left: RAIL.left,
          top: 4,
          bottom: 4,
          width: RAIL.width,
          borderRadius: RAIL.width / 2,
          backgroundColor: withAlpha(theme.color.ink, RAIL.strength),
        }}
      />
      {WIDTHS.map((width, index) => (
        <Bar key={index} width={width} pass={pass} />
      ))}
    </View>
  );
}

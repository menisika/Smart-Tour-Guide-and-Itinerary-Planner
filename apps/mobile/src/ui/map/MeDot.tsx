import { useEffect, useId, useState } from 'react';
import { Animated, Platform, View } from 'react-native';
import Svg, { Defs, LinearGradient, Polygon, Stop } from 'react-native-svg';

import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

const DOT = 24;
const PULSE_OUT = 6;
const WEDGE = { width: 56, height: 46 } as const;
const UNSURE_OUT = 26;
/** Where the breath starts and ends (design/system/css/materials.css, `lg-pulse`). */
const BREATH = { from: 0.55, to: 1.9, opacity: 0.55 } as const;

/** The breath of the dot: it swells and fades; with "reduce motion" it stands still, half-grown. */
function Pulse() {
  const theme = useTheme();
  const [phase] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (theme.still) return undefined;
    const loop = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: theme.motion.duration.breath,
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [theme.still, theme.motion.duration.breath, phase]);

  const still = theme.still;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: -PULSE_OUT,
        left: -PULSE_OUT,
        width: DOT + 2 * PULSE_OUT,
        height: DOT + 2 * PULSE_OUT,
        borderRadius: theme.radius.full,
        backgroundColor: theme.color.accent,
        opacity: still
          ? BREATH.opacity / 2
          : phase.interpolate({ inputRange: [0, 1], outputRange: [BREATH.opacity, 0] }),
        transform: [
          {
            scale: still
              ? (BREATH.from + BREATH.to) / 2
              : phase.interpolate({ inputRange: [0, 1], outputRange: [BREATH.from, BREATH.to] }),
          },
        ],
      }}
    />
  );
}

/** Where the person faces: a wedge of light ahead of the dot. */
function Heading({ degrees }: { readonly degrees: number }) {
  const theme = useTheme();
  // Each wedge has its own gradient: two themes side by side draw it in two colours.
  const id = `me-heading-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View
      style={{
        position: 'absolute',
        left: DOT / 2 - WEDGE.height,
        top: DOT / 2 - WEDGE.height,
        width: 2 * WEDGE.height,
        height: 2 * WEDGE.height,
        transform: [{ rotate: `${degrees}deg` }],
      }}
    >
      {/* The wedge fills the upper half of a square centred on the dot, which turns about its centre. */}
      <Svg width={2 * WEDGE.height} height={2 * WEDGE.height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="1" x2="0" y2="0">
            <Stop offset="0" stopColor={theme.color.line} stopOpacity={0.62} />
            <Stop offset="0.92" stopColor={theme.color.line} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Polygon
          points={`${WEDGE.height},${WEDGE.height} ${WEDGE.height - WEDGE.width / 2},0 ${WEDGE.height + WEDGE.width / 2},0`}
          fill={`url(#${id})`}
        />
      </Svg>
    </View>
  );
}

/**
 * The mark of the person (design/system/parts/map.js, `meDot`): a dot with a
 * white ring and a darker one, which lift it off any ground; a wedge of light
 * for where they face, and a breath. An uncertain position loses the wedge
 * and the breath and gains a wide pale ring (OUT-4). It is drawn as a box of
 * 24 centred on its point.
 */
export function MeDot({
  heading,
  unsure = false,
}: {
  /** Degrees clockwise from the top of the screen; none when it is not known. */
  readonly heading?: number;
  readonly unsure?: boolean;
}) {
  const theme = useTheme();
  const { color } = theme;
  const sun = theme.scheme === 'sun';
  const ring = unsure
    ? `0 0 0 1.5px ${color.ink2}, 0 3px 9px ${withAlpha(color.photoMin, 0.3)}`
    : sun
      ? `0 0 0 2px ${color.ink}`
      : `0 0 0 1.5px ${color.line}, 0 3px 9px ${withAlpha(color.photoMin, 0.4)}`;
  return (
    <View aria-hidden style={{ width: DOT, height: DOT }}>
      {unsure ? (
        <View
          style={{
            position: 'absolute',
            top: -UNSURE_OUT,
            left: -UNSURE_OUT,
            width: DOT + 2 * UNSURE_OUT,
            height: DOT + 2 * UNSURE_OUT,
            borderRadius: theme.radius.full,
            backgroundColor: withAlpha(color.ink3, 0.22),
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: color.ink3,
          }}
        />
      ) : (
        <Pulse />
      )}
      {heading === undefined || unsure ? null : <Heading degrees={heading} />}
      <View
        style={{
          width: DOT,
          height: DOT,
          borderRadius: theme.radius.full,
          backgroundColor: unsure ? color.ink3 : color.accent,
          borderWidth: 3.5,
          borderColor: color.marker,
          boxShadow: ring,
        }}
      />
    </View>
  );
}

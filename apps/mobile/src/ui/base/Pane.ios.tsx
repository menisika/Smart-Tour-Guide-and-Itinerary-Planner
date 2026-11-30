import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { View, type ViewProps } from 'react-native';

import { useTheme } from '../theme/theme';
import type { RadiusRole } from '../tokens.generated';
import { glassPaneStyle, solidPaneStyle, type PaneKind } from './pane-style';

export interface PaneProps extends ViewProps {
  readonly kind?: PaneKind;
  /** The corner of the pane, by role. */
  readonly corner?: RadiusRole;
}

/**
 * A pane on iOS: the system's own Liquid Glass (iOS 26 and later), which
 * bends and lights what is behind it and answers a touch. On an earlier iOS
 * the pane keeps the fill and the edges of glass without the system's
 * material; with "reduce transparency", in the sun theme and in the saver
 * mode it is solid, as on every system.
 */
export function Pane({ kind = 'regular', corner = 'card', style, children, ...rest }: PaneProps) {
  const theme = useTheme();
  const borderRadius = theme.radius[corner];

  if (theme.solid) {
    return (
      <View {...rest} style={[{ borderRadius }, solidPaneStyle(theme, kind), style]}>
        {children}
      </View>
    );
  }

  if (!isLiquidGlassAvailable()) {
    return (
      <View {...rest} style={[{ borderRadius }, glassPaneStyle(theme, kind), style]}>
        {children}
      </View>
    );
  }

  return (
    <GlassView
      {...rest}
      glassEffectStyle={kind === 'clear' ? 'clear' : 'regular'}
      colorScheme={theme.scheme === 'dark' ? 'dark' : 'light'}
      isInteractive={kind !== 'regular'}
      {...(kind === 'tint' ? { tintColor: theme.color.accent } : {})}
      style={[{ borderRadius }, style]}
    >
      {children}
    </GlassView>
  );
}

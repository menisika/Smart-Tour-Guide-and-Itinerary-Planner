import { Platform, View, type ViewProps, type ViewStyle } from 'react-native';

import { useTheme } from '../theme/theme';
import type { RadiusRole } from '../tokens.generated';
import { glassBackdrop, glassPaneStyle, solidPaneStyle, type PaneKind } from './pane-style';

export interface PaneProps extends ViewProps {
  readonly kind?: PaneKind;
  /** The corner of the pane, by role. */
  readonly corner?: RadiusRole;
}

/** What the browser knows and React Native's types do not: the blur behind a pane, and its bright edge. */
type WebStyle = ViewStyle & {
  backdropFilter?: string;
  WebkitBackdropFilter?: string;
  maskImage?: string;
  WebkitMaskImage?: string;
  maskClip?: string;
  WebkitMaskClip?: string;
  maskComposite?: string;
  WebkitMaskComposite?: string;
};

/**
 * A pane: Liquid Glass over the content, or the solid surface it becomes on
 * Android, in the sun theme, in the saver mode and with "reduce
 * transparency". This file draws the pane for the web and for Android; iOS
 * has the system's own material (`Pane.ios.tsx`).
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

  const backdrop = glassBackdrop(theme, kind);
  const glass: WebStyle = {
    borderRadius,
    ...glassPaneStyle(theme, kind),
    ...(Platform.OS === 'web' ? { backdropFilter: backdrop, WebkitBackdropFilter: backdrop } : {}),
  };
  const { lgEdge, lgEdgeLow, photoMin } = theme.color;
  // The edge is the border of the pane and nothing inside it: what is opaque in a mask is kept.
  // Two layers — the inside of the border and the whole — and what one holds and the other not.
  // The box of each layer is its clip: `mask-image` takes images only, and a box written into it
  // voided the whole mask, so the gradient washed over all of the pane.
  const border = `linear-gradient(${photoMin} 0 0), linear-gradient(${photoMin} 0 0)`;
  const boxes = 'padding-box, border-box';
  // The bright edge of a pane of glass: strongest where the light comes from.
  const edge: WebStyle = {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius,
    borderWidth: 1.25,
    borderColor: 'transparent',
    pointerEvents: 'none',
    backgroundImage: `linear-gradient(150deg, ${lgEdge} 0%, ${lgEdgeLow} 26%, transparent 52%, ${lgEdgeLow} 78%, ${lgEdge} 100%)`,
    maskImage: border,
    WebkitMaskImage: border,
    maskClip: boxes,
    WebkitMaskClip: boxes,
    maskComposite: 'exclude',
    WebkitMaskComposite: 'xor',
  };

  return (
    <View {...rest} style={[glass, style]}>
      {Platform.OS === 'web' && kind !== 'tint' ? <View aria-hidden style={edge} /> : null}
      {children}
    </View>
  );
}

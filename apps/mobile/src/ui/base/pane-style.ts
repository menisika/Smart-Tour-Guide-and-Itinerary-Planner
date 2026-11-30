import type { ViewStyle } from 'react-native';

import { withAlpha } from '../theme/colour';
import type { Theme } from '../theme/theme';

/**
 * The three kinds of pane (design/system/css/materials.css):
 * - `regular` — a sheet, a bar, a card of controls; may carry text;
 * - `clear` — a small control over the map; never over a photograph;
 * - `tint` — glass that takes the accent: the one prominent action.
 */
export type PaneKind = 'regular' | 'clear' | 'tint';

/** How strongly the accent fills a pane of tinted glass. */
const TINT_STRENGTH = 0.86;

/** A solid pane: the same shape, an opaque surface with the shadow of its level. */
export function solidPaneStyle(theme: Theme, kind: PaneKind): ViewStyle {
  const material = theme.system === 'android';
  const ground =
    kind === 'tint'
      ? theme.color.accent
      : kind === 'clear'
        ? theme.color.mdSurfaceHigh
        : material
          ? theme.color.mdSurface
          : theme.color.surface;
  return {
    backgroundColor: ground,
    boxShadow: material ? theme.lift.md2 : theme.lift.glass,
  };
}

/** The fill and the edges of a pane of glass, without the blur behind it. */
export function glassPaneStyle(theme: Theme, kind: PaneKind): ViewStyle {
  const { color } = theme;
  if (kind === 'tint') {
    return {
      backgroundColor: withAlpha(color.accent, TINT_STRENGTH),
      boxShadow: `inset 0 0 0 0.5px ${withAlpha(color.photoMax, 0.3)}, inset 0 10px 14px -8px ${withAlpha(color.photoMax, 0.5)}, inset 0 -10px 14px -10px ${withAlpha(color.photoMin, 0.25)}, 0 6px 14px ${withAlpha(color.accent, 0.24)}, 0 2px 6px ${withAlpha(color.photoMin, 0.16)}`,
    };
  }
  return {
    backgroundColor: kind === 'clear' ? color.lgFillClear : color.lgFill,
    boxShadow: `inset 0 0 0 0.5px ${color.lgEdgeLow}, inset 0 0 16px ${color.lgInner}, ${theme.lift.glass}`,
  };
}

/** The blur, the saturation and the lift of light behind a pane of glass, as a CSS filter. */
export function glassBackdrop(theme: Theme, kind: PaneKind): string {
  return `blur(${theme.blur[kind]}px) saturate(1.9) brightness(1.05)`;
}

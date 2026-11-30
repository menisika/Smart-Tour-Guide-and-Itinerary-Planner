import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '../theme/theme';

/** How a control looks while it is pressed and while it cannot be used (design/system/css/core.css). */
const PRESSED = { scale: 0.96, opacity: 0.86 } as const;
const UNAVAILABLE_OPACITY = 0.4;
const FOCUS_RING = { width: 2.5, offset: 2 } as const;

/** A state a specimen shows without a finger or a keyboard; a screen never sets it. */
export type ShownState = 'pressed' | 'focused';

export interface TouchProps extends Omit<PressableProps, 'style' | 'children'> {
  readonly style?: StyleProp<ViewStyle>;
  readonly children?: ReactNode;
  /** For the components page: draw the control as pressed or as focused. */
  readonly shown?: ShownState | undefined;
  /**
   * The control is drawn smaller than it can be touched: it keeps the least
   * target of the system around itself. On by default.
   */
  readonly fullTarget?: boolean;
}

type WebTransition = ViewStyle & {
  transitionProperty?: string;
  transitionDuration?: string;
  transitionTimingFunction?: string;
};

/**
 * Anything that can be touched. It is at least the target size of its system,
 * answers a press at once, shows keyboard focus with a ring, and keeps its
 * place and its words when it cannot be used.
 */
export function Touch({
  style,
  children,
  shown,
  disabled,
  fullTarget = true,
  ...rest
}: TouchProps) {
  const theme = useTheme();
  const { press } = theme.motion.duration;
  const transition: WebTransition = theme.still
    ? {}
    : {
        transitionProperty: 'transform, opacity',
        transitionDuration: `${press}ms`,
        transitionTimingFunction: `cubic-bezier(${theme.motion.easing.standard.join(', ')})`,
      };

  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      disabled={disabled}
      style={(state) => {
        const pressed = !disabled && (state.pressed || shown === 'pressed');
        const focused = (state as { focused?: boolean }).focused === true || shown === 'focused';
        return [
          fullTarget ? { minWidth: theme.size.target, minHeight: theme.size.target } : null,
          transition,
          style,
          pressed ? { transform: [{ scale: PRESSED.scale }], opacity: PRESSED.opacity } : null,
          disabled ? { opacity: UNAVAILABLE_OPACITY } : null,
          focused
            ? {
                outlineStyle: 'solid',
                outlineWidth: FOCUS_RING.width,
                outlineOffset: FOCUS_RING.offset,
                outlineColor: theme.color.focus,
              }
            : null,
        ];
      }}
    >
      {children}
    </Pressable>
  );
}

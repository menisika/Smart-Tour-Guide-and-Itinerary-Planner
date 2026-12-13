import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../theme/theme';

/** How a control looks while it is pressed and while it cannot be used (design/system/css/core.css). */
const PRESSED = { scale: 0.96, opacity: 0.86 } as const;
const UNAVAILABLE_OPACITY = 0.4;
/**
 * The ring of keyboard focus. The design system draws it two points outside
 * a control (design/system/css/core.css); here it is drawn inside the edge of
 * the control, by the owner's decision of 2 December 2026: a ring outside is
 * cut by whatever holds the control — a sheet, a scrolling list — or runs
 * past its edge, and a ring inside never leaves the frame.
 */
const FOCUS_RING_WIDTH = 2.5;

/**
 * No outline of the browser's own around what has the focus: the ring below
 * stands for it. Its style is set as well as its width: Chrome draws an
 * outline of style `auto` — its own ring, which a browser gives what has the
 * focus — whatever width it is given; a solid line no wide draws nothing.
 */
export const NO_OUTLINE = { outlineStyle: 'solid', outlineWidth: 0 } as const satisfies ViewStyle;

/** What marks the ring on a page, for a test in a real browser. */
export const FOCUS_RING_ID = 'focus-ring';

/**
 * The ring of keyboard focus: the last thing inside what has the focus, over
 * everything else it holds and along its edge — a line drawn as an outline
 * would lie under a pane that fills the control. It takes no press.
 */
export function FocusRing({
  radius = 0,
  frame,
}: {
  readonly radius?: ViewStyle['borderRadius'];
  /** Where in the control the ring is drawn, when not along its edge (`TouchProps.ringFrame`). */
  readonly frame?: ViewStyle | undefined;
}) {
  const theme = useTheme();
  return (
    <View
      aria-hidden
      testID={FOCUS_RING_ID}
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        borderRadius: radius,
        borderWidth: FOCUS_RING_WIDTH,
        borderColor: theme.color.focus,
        pointerEvents: 'none',
        ...frame,
      }}
    />
  );
}

/**
 * Whether the focus an element has just received is one to show
 * (`:focus-visible`): it came from a keyboard, not from a press of the mouse
 * or of a finger. A browser knows which; a phone gives a control the focus
 * only from a keyboard or a switch, so there it always is.
 */
export function focusIsToShow(event: {
  readonly target: unknown;
  readonly currentTarget: unknown;
}) {
  if (Platform.OS !== 'web') return true;
  // The focus of something inside the control is not the control's.
  if (event.target !== event.currentTarget) return false;
  const element = event.target as { matches?: (selector: string) => boolean } | null;
  try {
    return element?.matches?.(':focus-visible') ?? true;
  } catch {
    // An engine that does not know the selector cannot tell: the ring is shown.
    return true;
  }
}

/**
 * The press of a control as it is drawn now. A `Pressable` — of React Native
 * and of react-native-web alike — takes its `onPress` and `disabled` in a
 * passive effect, and React runs the passive effects of a render that no press
 * started (an answer that came, a timer) in a task after the one that drew it.
 * A press in between would reach the control as it was drawn before: an action
 * that was busy and is ready again would do nothing, and one that has just been
 * disabled would still act. So the `Pressable` is given one handler for good,
 * which calls the handler of the last render, taken as that render is committed.
 */
function usePressOfNow(
  onPress: PressableProps['onPress'],
  disabled: PressableProps['disabled'],
): (event: GestureResponderEvent) => void {
  const now = useRef({ onPress, disabled });
  useLayoutEffect(() => {
    now.current = { onPress, disabled };
  });
  return useCallback((event: GestureResponderEvent) => {
    const drawn = now.current;
    if (drawn.disabled !== true) drawn.onPress?.(event);
  }, []);
}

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
  /**
   * Where the ring of keyboard focus is drawn, for a control whose reach runs
   * under something else — the grabber of a sheet, under the head: the ring
   * goes round its sign instead of along its edge, and covers nothing. An
   * absolute frame inside the control, with its own corners.
   */
  readonly ringFrame?: ViewStyle;
}

type WebTransition = ViewStyle & {
  transitionProperty?: string;
  transitionDuration?: string;
  transitionTimingFunction?: string;
};

/**
 * Anything that can be touched. It is at least the target size of its system,
 * answers a press at once, shows keyboard focus with a ring — and only
 * keyboard focus: a press of the mouse or of a finger leaves no ring —, and
 * keeps its place and its words when it cannot be used.
 */
export function Touch({
  style,
  children,
  shown,
  disabled,
  fullTarget = true,
  ringFrame,
  onFocus,
  onBlur,
  onPress,
  ...rest
}: TouchProps) {
  const theme = useTheme();
  const [focusShown, setFocusShown] = useState(false);
  const pressOfNow = usePressOfNow(onPress, disabled);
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
      onPress={pressOfNow}
      onFocus={(event) => {
        setFocusShown(focusIsToShow(event));
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocusShown(false);
        onBlur?.(event);
      }}
      style={(state) => {
        const pressed = !disabled && (state.pressed || shown === 'pressed');
        return [
          // The ring is the control's own (`FocusRing`); a browser adds none.
          NO_OUTLINE,
          fullTarget ? { minWidth: theme.size.target, minHeight: theme.size.target } : null,
          transition,
          style,
          pressed ? { transform: [{ scale: PRESSED.scale }], opacity: PRESSED.opacity } : null,
          disabled ? { opacity: UNAVAILABLE_OPACITY } : null,
        ];
      }}
    >
      {children}
      {focusShown || shown === 'focused' ? (
        <FocusRing
          radius={ringFrame?.borderRadius ?? StyleSheet.flatten(style)?.borderRadius}
          frame={ringFrame}
        />
      ) : null}
    </Pressable>
  );
}

import { useCallback, useEffect, useRef } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/** The value keeps its width as it changes (`min-width: 3.4em` of design/system/css/controls.css). */
const VALUE_EMS = 3.4;
/**
 * The least width the name keeps beside the keys, in ems of its text. Where
 * the row is too narrow for that, the keys and the value go under the name,
 * at its end, and the name has the width of the row.
 */
const NAME_LEAST_EMS = 6.5;

/**
 * A key held down steps on by itself: after a moment, then faster the longer
 * it is held, down to a step a frame or two apart — a long way is a hold,
 * not dozens of taps.
 */
export const HOLD = { delay: 400, first: 160, faster: 0.8, fastest: 40 } as const;

/** What a key does: a press steps once; held down, it steps on until let go or at its bound. */
function useHeldStep(step: (() => void) | undefined) {
  // The step of the last render: each step draws the value anew, and the next step is from it.
  const latest = useRef(step);
  useEffect(() => {
    latest.current = step;
  }, [step]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);
  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);
  const start = useCallback(() => {
    stop();
    repeated.current = false;
    let wait: number = HOLD.first;
    const tick = () => {
      const now = latest.current;
      // At its bound the key has no step: holding it on does nothing more.
      if (now === undefined) {
        stop();
        return;
      }
      repeated.current = true;
      now();
      wait = Math.max(HOLD.fastest, wait * HOLD.faster);
      timer.current = setTimeout(tick, wait);
    };
    timer.current = setTimeout(tick, HOLD.delay);
  }, [stop]);
  const press = useCallback(() => {
    // The press that ends a hold has stepped already.
    if (repeated.current) {
      repeated.current = false;
      return;
    }
    latest.current?.();
  }, []);
  return { onPressIn: start, onPressOut: stop, onPress: press };
}

export interface StepperProps {
  /** What is stepped; it names the group for a screen reader. */
  readonly name: string;
  /** A line under the name: the size of a step. */
  readonly note?: string;
  readonly value: string;
  /** What a screen reader says of each key. */
  readonly less: string;
  readonly more: string;
  /** A key without its step is there and cannot be pressed: the value is at its bound. */
  readonly onLess?: (() => void) | undefined;
  readonly onMore?: (() => void) | undefined;
  /**
   * The widest values the stepper can show. The value keeps the width of the
   * widest of them, so that a step never moves the keys, and steppers given
   * one list stand their keys in one column. It is the width the values take
   * in the face, the language and the size of text of the moment, not a
   * guess at it.
   */
  readonly widest?: readonly string[];
}

/**
 * A number that is stepped: two keys, never a wheel or a drag alone
 * (design/system/parts/controls.js, `stepper`); a key held down steps on by
 * itself, faster the longer it is held. The value is told to a screen reader
 * as it changes, and a key at a bound cannot be pressed.
 */
export function Stepper({ name, note, value, less, more, onLess, onMore, widest }: StepperProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const side = theme.size.control;
  const clock = theme.text('clockM');
  const body = theme.text('body');
  const lessHeld = useHeldStep(onLess);
  const moreHeld = useHeldStep(onMore);

  const key = (
    icon: IconName,
    label: string,
    step: (() => void) | undefined,
    held: ReturnType<typeof useHeldStep>,
  ) => (
    <Touch
      accessibilityLabel={label}
      disabled={step === undefined}
      {...held}
      style={{
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.surface2,
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
      }}
    >
      <Icon name={icon} />
    </Touch>
  );

  return (
    <View
      role="group"
      aria-label={name}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        // Gone under the name, the keys keep to the end of the row, where they stand beside it.
        justifyContent: 'flex-end',
        columnGap: space[12],
        rowGap: space[4],
      }}
    >
      <View
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: (body.fontSize ?? 0) * NAME_LEAST_EMS,
          minWidth: 0,
        }}
      >
        <Txt type="body">{name}</Txt>
        {note === undefined ? null : (
          <Txt type="caption" tone="ink2">
            {note}
          </Txt>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[12] }}>
        {key('minus', less, onLess, lessHeld)}
        <View style={{ minWidth: (clock.fontSize ?? 0) * VALUE_EMS }}>
          <Txt type="clockM" centred numberOfLines={1} aria-live="polite">
            {value}
          </Txt>
          {widest === undefined ? null : (
            // The widest values, set as the value is and given no height: they
            // lend it their width, and are neither seen nor read out.
            <View aria-hidden style={{ height: 0, overflow: 'hidden' }}>
              {[...new Set(widest)].map((sample) => (
                <Txt key={sample} type="clockM" numberOfLines={1}>
                  {sample}
                </Txt>
              ))}
            </View>
          )}
        </View>
        {key('plus', more, onMore, moreHeld)}
      </View>
    </View>
  );
}

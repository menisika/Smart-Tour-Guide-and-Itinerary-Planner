import { useEffect, useState } from 'react';
import { Animated, Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

/** The measures of the switch (design/system/css/controls.css). */
const TRACK = { width: 52, height: 32 } as const;
const TRAVEL = 20;
/** iOS: one thumb that slides. Android: a small thumb when off that grows when on. */
const THUMB = {
  ios: { off: { side: 26, at: 3 }, on: { side: 26, at: 3 } },
  android: { off: { side: 16, at: 8 }, on: { side: 24, at: 4 } },
} as const;
const OFF_TRACK_STRENGTH = 0.46;
const THUMB_SHADOW_STRENGTH = 0.28;
/** A switch that cannot be moved is drawn faint, as a control that cannot be used is. */
const HELD_STRENGTH = 0.4;
/** The sign at the start of a row, as `SettingRow` draws it. */
const ROW_SIGN = 22;

export interface SwitchProps {
  readonly label: string;
  /** The sign of what the switch is about, at the start of its row, as a row of settings has it. */
  readonly icon?: IconName;
  /** A line under the name: what the setting does — or, while it is held, why. */
  readonly note?: string;
  readonly on: boolean;
  readonly onChange?: (on: boolean) => void;
  /**
   * The setting is decided elsewhere and cannot be moved here. The row stays
   * in its place and is read out as an unavailable switch; the keyboard
   * passes it, as it passes any control that cannot be used. Only the track
   * is faint: the note that says why stays in ink that can be read.
   */
  readonly disabled?: boolean;
  /**
   * The row's own measures where it stands as a row of a card: the room
   * between its edge and its words, and the rule above it.
   */
  readonly style?: StyleProp<ViewStyle>;
}

/** A switch: the whole row is the control (design/system/parts/controls.js, `toggle`). */
export function Switch({ label, icon, note, on, onChange, disabled = false, style }: SwitchProps) {
  const theme = useTheme();
  const { color } = theme;
  const android = theme.system === 'android';
  const thumb = (android ? THUMB.android : THUMB.ios)[on ? 'on' : 'off'];
  const [slide] = useState(() => new Animated.Value(on ? TRAVEL : 0));

  useEffect(() => {
    const to = on ? TRAVEL : 0;
    if (theme.still) {
      slide.setValue(to);
      return undefined;
    }
    const move = Animated.spring(slide, {
      toValue: to,
      useNativeDriver: Platform.OS !== 'web',
    });
    move.start();
    return () => {
      move.stop();
    };
  }, [on, slide, theme.still]);

  const edge =
    theme.scheme === 'sun'
      ? `inset 0 0 0 1.5px ${color.ink}`
      : android && !on
        ? `inset 0 0 0 2px ${color.ink3}`
        : undefined;

  const row: StyleProp<ViewStyle> = [
    {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.space[12],
      alignSelf: 'stretch',
      minHeight: theme.size.control,
    },
    style,
  ];
  const inside = (
    <>
      {icon === undefined ? null : <Icon name={icon} tone="ink2" size={ROW_SIGN} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="body" tone={disabled ? 'ink2' : 'ink'}>
          {label}
        </Txt>
        {note === undefined ? null : (
          <Txt type="caption" tone="ink2">
            {note}
          </Txt>
        )}
      </View>
      <View
        aria-hidden
        style={{
          width: TRACK.width,
          height: TRACK.height,
          borderRadius: TRACK.height / 2,
          overflow: 'hidden',
          backgroundColor: on ? color.line : android ? color.surface2 : color.surface,
          ...(edge === undefined ? {} : { boxShadow: edge }),
          ...(disabled ? { opacity: HELD_STRENGTH } : {}),
        }}
      >
        {on || android ? null : (
          <View
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              backgroundColor: withAlpha(color.ink3, OFF_TRACK_STRENGTH),
            }}
          />
        )}
        <Animated.View
          style={{
            position: 'absolute',
            left: thumb.at,
            top: thumb.at,
            width: thumb.side,
            height: thumb.side,
            borderRadius: thumb.side / 2,
            backgroundColor: android && !on ? color.ink3 : color.marker,
            ...(android
              ? {}
              : {
                  boxShadow: `0 2px 5px ${withAlpha(color.photoMin, THUMB_SHADOW_STRENGTH)}`,
                }),
            transform: [{ translateX: slide }],
          }}
        />
      </View>
    </>
  );

  // A control that cannot be used is a row that says what it is: a press, a
  // pressed look and a ring of focus are a control's that can.
  if (disabled) {
    return (
      <View role="switch" aria-checked={on} aria-disabled style={row}>
        {inside}
      </View>
    );
  }
  return (
    <Touch
      role="switch"
      aria-checked={on}
      onPress={
        onChange === undefined
          ? undefined
          : () => {
              onChange(!on);
            }
      }
      style={row}
    >
      {inside}
    </Touch>
  );
}

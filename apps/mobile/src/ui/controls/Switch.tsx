import { useEffect, useState } from 'react';
import { Animated, Platform, View } from 'react-native';

import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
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

export interface SwitchProps {
  readonly label: string;
  /** A line under the name: what the setting does. */
  readonly note?: string;
  readonly on: boolean;
  readonly onChange?: (on: boolean) => void;
}

/** A switch: the whole row is the control (design/system/parts/controls.js, `toggle`). */
export function Switch({ label, note, on, onChange }: SwitchProps) {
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
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space[12],
        alignSelf: 'stretch',
        minHeight: theme.size.control,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="body">{label}</Txt>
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
    </Touch>
  );
}

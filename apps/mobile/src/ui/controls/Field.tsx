import { useState } from 'react';
import { TextInput, View, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme, type Theme } from '../theme/theme';

/** The caret drawn in a field shown as being written in (design/system/css/controls.css). */
const CARET = { width: 2, height: 1.15 } as const;
const NOTE_ICON = 15;
const WELL_ICON = 20;

export interface FieldProps {
  /** The name over the field; it names the field for a screen reader too. */
  readonly name: string;
  readonly value?: string;
  /** What stands in an empty field. */
  readonly hint?: string;
  /** A line under the field; when the field is wrong, what is wrong. */
  readonly note?: string;
  /** What was written cannot be taken: said in words and with an icon, under the field. */
  readonly wrong?: boolean;
  /** An icon at the end of the well. */
  readonly icon?: IconName;
  /** Given, the field takes writing; without it the field shows what it holds. */
  readonly onChangeText?: (value: string) => void;
  /** For the components page: draw the field as being written in, with its caret. */
  readonly shown?: 'focused';
}

function wellStyle(theme: Theme, active: boolean, wrong: boolean): ViewStyle {
  const { color, space } = theme;
  const android = theme.system === 'android';
  const ring = wrong ? color.stop : active ? (android ? color.accentInk : color.ink) : undefined;
  const edge = android
    ? `inset 0 ${ring === undefined ? -1 : -2.5}px 0 ${ring ?? color.ink2}`
    : ring !== undefined
      ? `inset 0 0 0 2px ${ring}`
      : theme.scheme === 'sun'
        ? `inset 0 0 0 1.5px ${color.ink}`
        : undefined;
  return {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[8],
    minHeight: theme.size.control,
    paddingVertical: space[12],
    paddingLeft: space[16],
    paddingRight: space[12],
    backgroundColor: color.surface2,
    ...(android
      ? {
          borderTopLeftRadius: theme.radius.xs,
          borderTopRightRadius: theme.radius.xs,
        }
      : { borderRadius: theme.radius.s }),
    ...(edge === undefined ? {} : { boxShadow: edge }),
  };
}

/**
 * A field (design/system/parts/controls.js, `field`). iOS has a round well;
 * Android has the filled field of Material 3, with its line at the foot.
 */
export function Field({
  name,
  value = '',
  hint = '',
  note,
  wrong = false,
  icon,
  onChangeText,
  shown,
}: FieldProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const [focused, setFocused] = useState(false);
  const active = focused || shown === 'focused';
  const empty = value === '';

  // The well takes the height of its words from a copy of them laid out as text, which also
  // carries the caret a specimen draws; the field itself lies over that copy.
  const well = (
    <View style={wellStyle(theme, active, wrong)}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt aria-hidden type="body" style={{ color: 'transparent' }}>
          {empty ? hint : value}
          {shown === 'focused' ? (
            <View
              style={{
                width: CARET.width,
                height: theme.text('body').fontSize ?? 0,
                transform: [{ scaleY: CARET.height }],
                backgroundColor: color.accentInk,
              }}
            />
          ) : null}
        </Txt>
        <TextInput
          value={value}
          placeholder={hint}
          placeholderTextColor={color.ink2}
          editable={onChangeText !== undefined}
          {...(onChangeText === undefined ? {} : { onChangeText })}
          onFocus={() => {
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
          }}
          multiline
          scrollEnabled={false}
          accessibilityLabel={name}
          aria-invalid={wrong}
          cursorColor={color.accentInk}
          selectionColor={color.accentInk}
          maxFontSizeMultiplier={theme.largest('body')}
          style={[
            theme.text('body'),
            {
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              padding: 0,
              color: color.ink,
              overflow: 'hidden',
            },
          ]}
        />
      </View>
      {icon === undefined ? null : <Icon name={icon} tone="ink2" size={WELL_ICON} />}
    </View>
  );

  return (
    <View>
      <Txt type="label" tone="ink2" style={{ marginBottom: space[6] }}>
        {name}
      </Txt>
      {well}
      {note === undefined ? null : (
        <View
          {...(wrong ? { role: 'alert' as const } : {})}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: space[6],
            marginTop: space[6],
          }}
        >
          {wrong ? <Icon name="alert" tone="stop" size={NOTE_ICON} /> : null}
          <Txt type="caption" tone={wrong ? 'stop' : 'ink2'} style={{ flex: 1 }}>
            {note}
          </Txt>
        </View>
      )}
    </View>
  );
}

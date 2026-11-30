import { TextInput, View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

export interface CodeFieldProps {
  /** What the code is: the name of the one field for a screen reader. */
  readonly name: string;
  /** The digits entered so far. */
  readonly digits: string;
  readonly length?: number;
  readonly onChangeDigits?: (digits: string) => void;
}

/**
 * A one-time code, a cell to a digit (ACC-3; design/system/parts/controls.js,
 * `code`). It is one field for a screen reader and for the keyboard: an
 * unseen text field lies over the cells, and the cells show what it holds,
 * the one that takes the next digit ringed.
 */
export function CodeField({ name, digits, length = 6, onChangeDigits }: CodeFieldProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const sun = theme.scheme === 'sun';
  return (
    <View style={{ flexDirection: 'row', gap: space[8], borderRadius: theme.radius.s }}>
      {Array.from({ length }, (_, index) => {
        const next = index === digits.length;
        const ring = next
          ? `inset 0 0 0 2px ${color.accentInk}`
          : sun
            ? `inset 0 0 0 1.5px ${color.ink}`
            : undefined;
        return (
          <View
            key={index}
            aria-hidden
            style={{
              flex: 1,
              height: theme.size.action,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: theme.radius.s,
              backgroundColor: color.surface2,
              ...(ring === undefined ? {} : { boxShadow: ring }),
            }}
          >
            <Txt type="clockM">{digits[index] ?? ''}</Txt>
          </View>
        );
      })}
      <TextInput
        value={digits}
        editable={onChangeDigits !== undefined}
        {...(onChangeDigits === undefined
          ? {}
          : {
              onChangeText: (text: string) => {
                onChangeDigits(text.replace(/\D/g, ''));
              },
            })}
        accessibilityLabel={name}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={length}
        caretHidden
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          opacity: 0,
        }}
      />
    </View>
  );
}

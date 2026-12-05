import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/** The mark of a row (design/system/css/controls.css). */
const MARK = 22;
/** The radio button of Material 3: its ring, the gap inside it, its dot. */
const RADIO = { ring: 2, dot: 11 } as const;
const ANDROID_ROW = 56;

export interface Option {
  readonly label: string;
  readonly note?: string;
  /** A sign before the words, where it says at a glance what the option is: a position, the map. */
  readonly icon?: IconName;
}

/** The side of the sign before the words of an option. */
const SIGN = 22;

export interface OptionsProps {
  /** What is being chosen: the name of the group for a screen reader. */
  readonly name: string;
  readonly items: readonly Option[];
  readonly chosen: number;
  readonly onChoose?: (index: number) => void;
  /** The language of the words of the options, where it is not the interface's (a list of languages). */
  readonly langs?: readonly string[];
}

/**
 * One of several, as rows (design/system/parts/controls.js, `options`). iOS
 * marks the chosen row with a tick at its end; Android puts a radio button at
 * its start.
 */
export function Options({ name, items, chosen, onChoose, langs }: OptionsProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const android = theme.system === 'android';

  return (
    <View role="radiogroup" aria-label={name}>
      {items.map((item, index) => {
        const on = index === chosen;
        const lang = langs?.[index];
        const mark = android ? (
          <View
            style={{
              width: MARK,
              height: MARK,
              borderRadius: theme.radius.full,
              borderWidth: RADIO.ring,
              borderColor: on ? color.accentInk : color.ink2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {on ? (
              <View
                style={{
                  width: RADIO.dot,
                  height: RADIO.dot,
                  borderRadius: theme.radius.full,
                  backgroundColor: color.accentInk,
                }}
              />
            ) : null}
          </View>
        ) : (
          <View style={{ width: MARK, height: MARK, opacity: on ? 1 : 0 }}>
            <Icon name="check" tone="accentInk" size={MARK} />
          </View>
        );
        return (
          <Touch
            key={item.label}
            role="radio"
            aria-checked={on}
            onPress={
              onChoose === undefined
                ? undefined
                : () => {
                    onChoose(index);
                  }
            }
            style={[
              {
                flexDirection: android ? 'row-reverse' : 'row',
                alignItems: 'center',
                gap: space[12],
                minHeight: android ? ANDROID_ROW : theme.size.control,
                paddingVertical: space[8],
              },
              index > 0 && !android ? { boxShadow: `inset 0 0.5px 0 ${color.rule}` } : null,
            ]}
          >
            {item.icon === undefined ? null : (
              <Icon name={item.icon} tone={on ? 'accentInk' : 'ink2'} size={SIGN} />
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt type={on ? 'bodyStrong' : 'body'} {...(lang === undefined ? {} : { lang })}>
                {item.label}
              </Txt>
              {item.note === undefined ? null : (
                <Txt type="caption" tone="ink2">
                  {item.note}
                </Txt>
              )}
            </View>
            <View aria-hidden>{mark}</View>
          </Touch>
        );
      })}
    </View>
  );
}

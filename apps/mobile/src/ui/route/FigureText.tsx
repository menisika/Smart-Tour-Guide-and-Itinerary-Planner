import { Text } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/** How large the words of a figure are drawn beside its numbers. */
const WORD_SHARE = 0.6;
/** A run of letters: the half of the day of a clock of twelve hours, a unit. */
const WORDS = /(\p{L}+)/u;

/**
 * A figure in the clock face — "10:00 AM – 11:15 AM", "1.7 km" — whose words
 * are drawn smaller than its numbers, so that the numbers are read first and
 * a clock of twelve hours takes little more room than one of twenty-four. It
 * is one line of text, read as it is written.
 */
export function FigureText({ children }: { readonly children: string }) {
  const theme = useTheme();
  const size = theme.text('clockM').fontSize ?? 0;
  const parts = children.split(WORDS).filter((part) => part !== '');
  return (
    <Txt type="clockM" numberOfLines={1}>
      {parts.map((part, index) =>
        WORDS.test(part) ? (
          <Text key={index} style={{ fontSize: Math.round(size * WORD_SHARE) }}>
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Txt>
  );
}

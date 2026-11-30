import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Touch } from '../base/Touch';
import { icons } from '../icons.generated';
import { useTheme } from '../theme/theme';

const STAR = 30;
const MOST_WIDTH = 300;
const KEYS = [1, 2, 3, 4, 5] as const;

/** The outline of the product's star; a chosen star is filled, which `Icon` does not do to a line icon. */
const STAR_PATH = icons.star.shapes[0].attrs.d;

export interface RatingProps {
  /** What is rated: the name of the group for a screen reader. */
  readonly name: string;
  /** One to five; 0 for "not yet". */
  readonly value: number;
  /** What a screen reader says of each key: its own number. */
  readonly say: (n: number) => string;
  readonly onRate?: (n: number) => void;
}

/**
 * A rating of one to five (FBK-1; design/system/parts/controls.js, `rate`).
 * The chosen star and those before it are filled.
 */
export function Rating({ name, value, say, onRate }: RatingProps) {
  const theme = useTheme();
  const side = theme.size.key;
  return (
    <View
      role="radiogroup"
      aria-label={name}
      style={{ flexDirection: 'row', justifyContent: 'space-between', maxWidth: MOST_WIDTH }}
    >
      {KEYS.map((n) => {
        const colour = n <= value ? theme.color.accentInk : theme.color.ink3;
        return (
          <Touch
            key={n}
            role="radio"
            aria-checked={n === value}
            accessibilityLabel={say(n)}
            onPress={
              onRate === undefined
                ? undefined
                : () => {
                    onRate(n);
                  }
            }
            style={{
              width: side,
              height: side,
              borderRadius: theme.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Svg
              aria-hidden
              width={STAR}
              height={STAR}
              viewBox="0 0 24 24"
              fill={n <= value ? colour : 'none'}
              stroke={colour}
              strokeWidth={theme.iconStroke}
              strokeLinejoin="round"
            >
              <Path d={STAR_PATH} />
            </Svg>
          </Touch>
        );
      })}
    </View>
  );
}

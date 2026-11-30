import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { icons } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { Face } from './Face';

const STAR = 14;
const STARS = [1, 2, 3, 4, 5] as const;
/** What a person wrote is set as the page is: the guide's face, read at the size of the body. */
const REVIEW_LEADING = 1.45;

const STAR_PATH = icons.star.shapes[0].attrs.d;

/** One star: filled in the colour of the accent's ink when it counts, an outline otherwise. */
function Star({ on }: { readonly on: boolean }) {
  const theme = useTheme();
  const colour = on ? theme.color.accentInk : theme.color.ink3;
  return (
    <Svg
      aria-hidden
      width={STAR}
      height={STAR}
      viewBox="0 0 24 24"
      fill={on ? colour : 'none'}
      stroke={colour}
      strokeWidth={theme.iconStroke}
      strokeLinejoin="round"
    >
      <Path d={STAR_PATH} />
    </Svg>
  );
}

/** A rating shown, not asked for: the number, and five stars of which that many are filled. */
export function Stars({ value, label }: { readonly value: number; readonly label: string }) {
  const theme = useTheme();
  const filled = Math.round(value);
  return (
    <View
      role="img"
      aria-label={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[2] }}
    >
      <Txt type="labelStrong" aria-hidden style={{ marginRight: theme.space[4] }}>
        {value.toFixed(1)}
      </Txt>
      {STARS.map((n) => (
        <Star key={n} on={n <= filled} />
      ))}
    </View>
  );
}

export interface ReviewProps {
  readonly author: string;
  readonly date: string;
  readonly rating: number;
  /** What a screen reader says of the rating: "4 of 5". */
  readonly ratingLabel: string;
  readonly text: string;
  /** What a screen reader says for the control that leads to a Complaint (FBK-4). */
  readonly more: string;
  readonly onMore?: () => void;
}

/** A Review of a published Route (parts/party.js, `review`). */
export function Review({ author, date, rating, ratingLabel, text, more, onMore }: ReviewProps) {
  const theme = useTheme();
  const { space } = theme;
  const body = theme.text('body');
  const size = body.fontSize ?? 0;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space[10],
        paddingVertical: space[12],
      }}
    >
      <Face name={author} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            rowGap: space[2],
            columnGap: space[8],
          }}
        >
          <Txt type="labelStrong">{author}</Txt>
          <Txt type="caption" tone="ink2" style={{ flex: 1 }}>
            {date}
          </Txt>
          <Stars value={rating} label={ratingLabel} />
        </View>
        <Txt
          type="guideNote"
          style={{
            marginTop: space[4],
            fontSize: size,
            lineHeight: size * REVIEW_LEADING,
          }}
        >
          {text}
        </Txt>
      </View>
      <Touch
        accessibilityLabel={more}
        {...(onMore === undefined ? {} : { onPress: onMore })}
        style={{
          width: theme.size.target,
          height: theme.size.target,
          marginTop: -space[8],
          marginRight: -space[8],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="moreIos" tone="ink2" />
      </Touch>
    </View>
  );
}

import { Image, View, type DimensionValue, type ImageSourcePropType } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { Credit } from './Credit';
import { FILL } from './face';
import { Shade } from './Shade';

/** Under words, the credit moves to the top of the photograph, clear of the words and of the bar. */
const CREDIT_TOP = 108;

/**
 * The head of a page: a photograph of a Place with the words of the page over
 * its foot, on a shade that belongs to the photograph, not on glass
 * (design/system/parts/layout.js, `hero`). Without a height it fills the
 * place the page gives its head.
 */
export function Hero({
  source,
  height = '100%',
  kicker,
  title,
  credit,
}: {
  readonly source: ImageSourcePropType;
  readonly height?: DimensionValue;
  readonly kicker?: string;
  readonly title?: string;
  readonly credit?: string;
}) {
  const theme = useTheme();
  const { space } = theme;
  const words = kicker !== undefined || title !== undefined;
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height,
        overflow: 'hidden',
        backgroundColor: theme.color.mGround,
      }}
    >
      <Image
        source={source}
        resizeMode="cover"
        aria-hidden
        alt=""
        style={[FILL, { width: '100%', height: '100%' }]}
      />
      {words ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            paddingTop: space[56],
            paddingHorizontal: space[20],
            paddingBottom: space[16],
          }}
        >
          <Shade />
          {kicker === undefined ? null : (
            <Txt type="labelStrong" tone="onPhoto">
              {kicker}
            </Txt>
          )}
          {title === undefined ? null : (
            <Txt type="titleL" tone="onPhoto" role="heading" aria-level={1}>
              {title}
            </Txt>
          )}
        </View>
      ) : null}
      {credit === undefined ? null : (
        <Credit text={credit} style={words ? { top: CREDIT_TOP, bottom: 'auto' } : null} />
      )}
    </View>
  );
}

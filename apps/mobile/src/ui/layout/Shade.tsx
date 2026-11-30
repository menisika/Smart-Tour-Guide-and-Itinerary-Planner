import { useId } from 'react';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '../theme/theme';
import { FILL } from './face';

/**
 * The shade that belongs to a photograph: it darkens the foot of the picture
 * so that white words over it hold their contrast, and fades out upwards.
 */
export function Shade() {
  const theme = useTheme();
  const id = `shade-${useId().replace(/:/g, '')}`;
  return (
    <Svg aria-hidden width="100%" height="100%" preserveAspectRatio="none" style={FILL}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={theme.color.photoScrim} />
          <Stop offset="1" stopColor={theme.color.photoScrim} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

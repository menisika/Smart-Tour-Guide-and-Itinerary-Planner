import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/** The line of the sign on its grid of 96 units: up from the start, round the turn, and back (design/system/mark.js). */
const LINE = 'M34 78V26h20a17 17 0 0 1 0 34H34';
const LINE_WIDTH = 11;
/** The square of the start: 20 units with corners of 6, at (24, 68). */
const START = 'M30 68h8a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-8a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6Z';
/** The sign is drawn in the box 72 × 84 of its grid. */
const RATIO = 72 / 84;

/**
 * The sign of the product: the line leaves the square of the start, turns at
 * a stop and comes back. The line takes the accent; the square and the disc,
 * the ink. It says nothing: the name beside it does.
 */
export function Sign({ size }: { readonly size: number }) {
  const theme = useTheme();
  const { accent, ink } = theme.color;
  return (
    <Svg aria-hidden width={size * RATIO} height={size} viewBox="14 12 72 84">
      <G fill="none" strokeLinecap="round" strokeLinejoin="round">
        <Path d={LINE} stroke={accent} strokeWidth={LINE_WIDTH} />
        <Path d={START} fill={ink} />
        <Circle cx={71} cy={43} r={4.3} fill={ink} />
      </G>
    </Svg>
  );
}

/** The sign and the name together. `name` is the product's name, as the screen gives it. */
export function Brand({ name, sign = 22 }: { readonly name: string; readonly sign?: number }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[8] }}>
      <Sign size={sign} />
      <Txt type="wordmark">{name}</Txt>
    </View>
  );
}

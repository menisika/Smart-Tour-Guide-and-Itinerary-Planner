import Svg, {
  Circle,
  Ellipse,
  Line,
  Path,
  Polygon,
  Polyline,
  Rect,
  Text as SvgText,
} from 'react-native-svg';

import { useTheme } from '../theme/theme';
import { icons, type IconName, type IconShape } from '../icons.generated';
import type { ColorRole, FontRole } from '../tokens.generated';
import { font } from '../tokens.generated';
import { fontOf } from '../theme/fonts';

const SHAPES = {
  path: Path,
  circle: Circle,
  rect: Rect,
  line: Line,
  ellipse: Ellipse,
  polyline: Polyline,
  polygon: Polygon,
} as const;

/** The face of a numeral inside an icon: what is a number is set in the face of numbers. */
const NUMERAL: FontRole = 'num';

function Shape({ shape, colour }: { readonly shape: IconShape; readonly colour: string }) {
  // `currentColor` in a drawing is the colour of the icon.
  const attrs = Object.fromEntries(
    Object.entries(shape.attrs).map(([name, value]) => [
      name,
      value === 'currentColor' ? colour : value,
    ]),
  );
  if (shape.tag === 'text') {
    const face = fontOf(NUMERAL, Number(shape.attrs.fontWeight), false, font[NUMERAL].fallback);
    return (
      <SvgText
        {...attrs}
        {...(face.fontFamily === undefined ? {} : { fontFamily: face.fontFamily })}
      >
        {shape.text}
      </SvgText>
    );
  }
  const Element = SHAPES[shape.tag];
  return <Element {...attrs} />;
}

export interface IconProps {
  readonly name: IconName;
  /** The side of the icon; the token `size.icon` by default. */
  readonly size?: number;
  /** The colour of the icon, by role; the ink by default. */
  readonly tone?: ColorRole;
  /**
   * What a screen reader says. An icon beside words says nothing, so most
   * icons have none; an icon that stands alone is named by its control.
   */
  readonly label?: string;
  /** Fill the shapes of a line icon: a star that is given, a mark that is on. */
  readonly filled?: boolean;
  /** The weight of the line, where a drawing needs another than the theme's: a tick. */
  readonly weight?: number;
}

/** One of the product's own icons: a line on a 24-unit grid, in the colour of its text. */
export function Icon({ name, size, tone = 'ink', label, filled = false, weight }: IconProps) {
  const theme = useTheme();
  const drawing = icons[name];
  const colour = theme.color[tone];
  const side = size ?? theme.size.icon;

  return (
    <Svg
      width={side}
      height={side}
      // An icon keeps its size in a row too narrow for its words: the words wrap instead.
      style={{ flexShrink: 0 }}
      viewBox="0 0 24 24"
      fill={drawing.filled || filled ? colour : 'none'}
      stroke={drawing.solid ? 'none' : colour}
      strokeWidth={weight ?? theme.iconStroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label === undefined
        ? { 'aria-hidden': true }
        : { accessible: true, accessibilityRole: 'image', accessibilityLabel: label })}
    >
      {drawing.shapes.map((shape, index) => (
        <Shape key={index} shape={shape} colour={colour} />
      ))}
    </Svg>
  );
}

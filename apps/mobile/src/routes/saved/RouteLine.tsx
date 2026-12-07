import Svg, { Path, Polyline } from 'react-native-svg';

import type { MapPosition } from '../../map';
import { useTheme } from '../../ui/theme/theme';

const SIDE = 104;
const MARGIN = 14;
const FINISH = 8;

/**
 * The line of a saved Route as a small picture for its card in the collection
 * (`EDT-6`; the approved screen `routes--usual`): the walking lines of its
 * legs on the ground of the map, fitted into the square, with the finish as a
 * black square. Drawn from what the version holds, so it is there with no
 * network and no base map.
 */
export function RouteLine({ lines }: { readonly lines: readonly (readonly MapPosition[])[] }) {
  const theme = useTheme();
  const { color } = theme;
  const points = lines.flat();
  if (points.length === 0) {
    return <Svg width="100%" height="100%" viewBox={`0 0 ${SIDE} ${SIDE}`} />;
  }
  const middle = points.reduce((sum, [, lat]) => sum + lat, 0) / points.length;
  // Degrees of longitude shrink towards the poles: the picture keeps the shape of the walk.
  const squeeze = Math.cos((middle * Math.PI) / 180);
  const xs = points.map(([lng]) => lng * squeeze);
  const ys = points.map(([, lat]) => lat);
  const [west, east] = [Math.min(...xs), Math.max(...xs)];
  const [south, north] = [Math.min(...ys), Math.max(...ys)];
  const span = Math.max(east - west, north - south, 1e-9);
  const scale = (SIDE - 2 * MARGIN) / span;
  const offsetX = (SIDE - (east - west) * scale) / 2;
  const offsetY = (SIDE - (north - south) * scale) / 2;
  const place = ([lng, lat]: MapPosition): readonly [number, number] => [
    offsetX + (lng * squeeze - west) * scale,
    offsetY + (north - lat) * scale,
  ];
  const drawn = lines
    .filter((line) => line.length > 1)
    .map((line) =>
      line
        .map(place)
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' '),
    );
  const last = points[points.length - 1];
  const [fx, fy] = last === undefined ? [0, 0] : place(last);
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${SIDE} ${SIDE}`}>
      <Path d={`M0 0H${String(SIDE)}V${String(SIDE)}H0Z`} fill={color.mGround} />
      {drawn.map((line, index) => (
        <Polyline
          key={`case-${String(index)}`}
          points={line}
          fill="none"
          stroke={color.lineCase}
          strokeWidth={7}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {drawn.map((line, index) => (
        <Polyline
          key={`line-${String(index)}`}
          points={line}
          fill="none"
          stroke={color.line}
          strokeWidth={4}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      <Path
        d={`M${(fx - FINISH / 2).toFixed(1)} ${(fy - FINISH / 2).toFixed(1)}h${String(FINISH)}v${String(FINISH)}h-${String(FINISH)}Z`}
        fill={color.ink}
        stroke={color.lineCase}
        strokeWidth={1.5}
      />
    </Svg>
  );
}

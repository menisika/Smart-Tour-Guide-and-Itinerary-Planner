import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

/**
 * - `next` — a Place still ahead;
 * - `current` — the one being visited: the accent;
 * - `done` — one behind: the colour of the line;
 * - `skipped` — one taken out: struck out, and still there to be taken back.
 */
export type StopState = 'next' | 'current' | 'done' | 'skipped';

const DISC = 24;

/**
 * A stop on the map of the plan (design/system/parts/map.js, `overlay`): a
 * numbered disc on the line. It is drawn centred on its point.
 */
export function StopDisc({
  order,
  state = 'next',
}: {
  readonly order: number;
  readonly state?: StopState;
}) {
  const theme = useTheme();
  const { color } = theme;
  const sun = theme.scheme === 'sun';
  const look = {
    next: { fill: color.marker, edge: color.line, ink: 'onMarker' },
    current: { fill: color.accent, edge: color.marker, ink: 'onMarker' },
    done: { fill: color.line, edge: color.marker, ink: 'marker' },
    skipped: { fill: color.surface, edge: color.ink3, ink: 'ink2' },
  } as const;
  const { fill, edge, ink } = look[state];
  return (
    <View
      style={{
        width: DISC,
        height: DISC,
        borderRadius: theme.radius.full,
        backgroundColor: fill,
        borderWidth: 2.5,
        borderColor: sun && state !== 'skipped' ? color.ink : edge,
        borderStyle: state === 'skipped' ? 'dashed' : 'solid',
        boxShadow: `0 1.5px 0 0.5px ${withAlpha(color.photoMin, 0.2)}`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Txt
        type="numeral"
        tone={ink}
        style={state === 'skipped' ? { textDecorationLine: 'line-through' } : null}
      >
        {order}
      </Txt>
    </View>
  );
}

/** The clock written on the line at a half-hour. */
export function ClockMark({ time }: { readonly time: string }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: 40,
        height: 20,
        borderRadius: 10,
        backgroundColor: theme.color.mark,
        borderWidth: 1,
        borderColor: theme.color.rule,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Txt type="micro" style={{ fontWeight: theme.text('labelStrong').fontWeight }}>
        {time}
      </Txt>
    </View>
  );
}

const SQUARE = 16;

/** Where the Outing starts and ends: a square, with the place's short name beside it. */
export function Terminus({ name }: { readonly name: string }) {
  const theme = useTheme();
  const { color, space } = theme;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[6] }}>
      <View
        style={{
          width: SQUARE,
          height: SQUARE,
          borderRadius: 4,
          backgroundColor: color.ink,
          borderWidth: 2,
          borderColor: color.mStreet,
        }}
      />
      <Txt
        type="labelStrong"
        style={{
          textShadowColor: color.mGround,
          textShadowRadius: 3,
          textShadowOffset: { width: 0, height: 0 },
        }}
      >
        {name}
      </Txt>
    </View>
  );
}

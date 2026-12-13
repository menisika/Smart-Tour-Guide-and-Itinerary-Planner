import { View, type LayoutChangeEvent } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

/**
 * - `next` — a Place still ahead;
 * - `current` — the one being visited: the accent;
 * - `done` — one behind: the colour of the line;
 * - `skipped` — one taken out: struck out, and still there to be taken back.
 */
export type StopState = 'next' | 'current' | 'done' | 'skipped';

/** The side of the disc of a stop, in points. */
export const STOP_DISC = 24;
const DISC = STOP_DISC;

/** How much of its colour the disc of a faint stop keeps. */
const FAINT_DISC = 0.45;

/**
 * A stop on the map of the plan (design/system/parts/map.js, `overlay`): a
 * numbered disc on the line. It is drawn centred on its point.
 */
export function StopDisc({
  order,
  state = 'next',
  faint = false,
}: {
  readonly order: number;
  readonly state?: StopState;
  /**
   * A stop of an option offered beside the one looked at: its disc lets the
   * map through, and its number keeps the ink it is read by.
   */
  readonly faint?: boolean;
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
        backgroundColor: faint ? withAlpha(fill, FAINT_DISC) : fill,
        borderWidth: 2.5,
        borderColor: withAlpha(
          sun && state !== 'skipped' ? color.ink : edge,
          faint ? FAINT_DISC : 1,
        ),
        borderStyle: state === 'skipped' ? 'dashed' : 'solid',
        ...(faint ? {} : { boxShadow: `0 1.5px 0 0.5px ${withAlpha(color.photoMin, 0.2)}` }),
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

/** The side of the disc of the Place chosen beside a Route, in points: larger than a stop's. */
export const CHOSEN_DISC = 30;

/**
 * A Place beside the Route that can be chosen, and no stop of it — a spare
 * Place that can be added, the point of a Custom Place: a disc with a sign
 * where a stop has its number, so that it is never read as one. It is quieter
 * than a stop — a white disc with a grey edge and sign —, and the one chosen takes
 * the accent and stands larger than the stops, so that it is found first.
 */
export function ChoiceDisc({
  sign,
  chosen = false,
}: {
  readonly sign: IconName;
  readonly chosen?: boolean;
}) {
  const theme = useTheme();
  const { color } = theme;
  const sun = theme.scheme === 'sun';
  const side = chosen ? CHOSEN_DISC : DISC;
  return (
    <View
      style={{
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        backgroundColor: chosen ? color.accent : color.marker,
        borderWidth: chosen ? 2.5 : 1.5,
        borderColor: sun ? color.ink : chosen ? color.marker : color.ink3,
        boxShadow: chosen ? theme.lift.marker : `0 1px 0 0.5px ${withAlpha(color.photoMin, 0.16)}`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* The marker is white in every theme: the grey of graphics holds 3 : 1 on it in each. */}
      <Icon name={sign} tone={chosen ? 'onAccent' : 'ink3'} size={chosen ? 18 : 14} />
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

/** The side of the square of a start or a finish, in points. */
export const TERMINUS_SQUARE = 16;

/** The square of a start or a finish, alone: what stands on the point. */
export function TerminusSquare() {
  const { color } = useTheme();
  return (
    <View
      style={{
        width: TERMINUS_SQUARE,
        height: TERMINUS_SQUARE,
        borderRadius: 4,
        backgroundColor: color.ink,
        borderWidth: 2,
        borderColor: color.mStreet,
      }}
    />
  );
}

/** The name beside the square, haloed in the map's ground so that it reads over streets and lines. */
export function TerminusName({ name }: { readonly name: string }) {
  const { color } = useTheme();
  return (
    <Txt
      type="labelStrong"
      numberOfLines={1}
      style={{
        textShadowColor: color.mGround,
        textShadowRadius: 3,
        textShadowOffset: { width: 0, height: 0 },
      }}
    >
      {name}
    </Txt>
  );
}

/** The flow of a square and its name, by the side the name is on. */
const NAME_FLOW = {
  right: 'row',
  none: 'row',
  left: 'row-reverse',
  above: 'column-reverse',
  below: 'column',
} as const;

/**
 * Where the Outing starts and ends: a square, with the place's short name
 * beside it, above it or below it on `side` — or, on `none`, the square
 * alone, the name laid out unseen so that it is measured still.
 */
export function Terminus({
  name,
  side = 'right',
  onNameLayout,
}: {
  readonly name: string;
  readonly side?: 'right' | 'left' | 'above' | 'below' | 'none';
  /** The size the name is drawn at: which side it goes on depends on it. */
  readonly onNameLayout?: (event: LayoutChangeEvent) => void;
}) {
  const { space } = useTheme();
  return (
    <View
      style={{
        flexDirection: NAME_FLOW[side],
        alignItems: 'center',
        gap: space[6],
      }}
    >
      <TerminusSquare />
      <View
        {...(onNameLayout === undefined ? {} : { onLayout: onNameLayout })}
        style={side === 'none' ? { opacity: 0 } : null}
      >
        <TerminusName name={name} />
      </View>
    </View>
  );
}

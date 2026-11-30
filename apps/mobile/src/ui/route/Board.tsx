import { View } from 'react-native';

import { Pane } from '../base/Pane';
import { Txt } from '../base/Txt';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';

/** Whether one is on time; the word says it, the lamp repeats it. */
export type StatusKind = 'ok' | 'warn' | 'stop' | 'held';

export interface StatusProps {
  readonly kind?: StatusKind;
  /** The state, in a word or two: "On time". */
  readonly lead: string;
  /** What follows from it: "finish at 16:45". */
  readonly rest?: string;
}

/** The line of status: a lamp, a word, and what follows from it. */
export function Status({ kind = 'ok', lead, rest }: StatusProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const lamp = {
    ok: { fill: color.line, ring: withAlpha(color.accent, 0.34) },
    warn: { fill: color.warn, ring: color.warnTint },
    stop: { fill: color.stop, ring: color.stopTint },
    held: { fill: color.ink3, ring: withAlpha(color.ink3, 0.26) },
  }[kind];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[8] }}>
      <View
        aria-hidden
        style={{
          width: 10,
          height: 10,
          borderRadius: theme.radius.full,
          backgroundColor: lamp.fill,
          boxShadow: `0 0 0 4px ${lamp.ring}`,
        }}
      />
      <Txt type="labelStrong" numberOfLines={1} style={{ flexShrink: 0 }}>
        {lead}
      </Txt>
      {rest === undefined ? null : (
        <Txt type="label" tone="ink2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {rest}
        </Txt>
      )}
    </View>
  );
}

export interface StripProps {
  /** The clock times of the start and of the finish. */
  readonly start: string;
  readonly finish: string;
  /** The length of the Outing, in minutes. */
  readonly total: number;
  /** Where the Outing is now, in minutes from the start. */
  readonly minute: number;
  readonly stops: readonly { readonly arriveMin: number; readonly leaveMin: number }[];
}

const DOT = 10;
const NOW = 18;

/** The whole Outing as a strip to scale: the Places as dots, "now" as a light on it. */
export function Strip({ start, finish, total, minute, stops }: StripProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const at = (m: number) => `${((m / total) * 100).toFixed(2)}%` as const;
  const done = stops.filter((s) => s.leaveMin <= minute).length;
  return (
    <View
      role="img"
      aria-label={`${done} / ${stops.length}, ${start} – ${finish}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[8], marginTop: space[6] }}
    >
      <Txt type="numeral" aria-hidden>
        {start}
      </Txt>
      <View aria-hidden style={{ flex: 1, height: 12 }}>
        <View
          style={{
            position: 'absolute',
            top: 4,
            left: 0,
            right: 0,
            height: 4,
            borderRadius: 2,
            backgroundColor: theme.scheme === 'sun' ? color.ink3 : withAlpha(color.ink, 0.2),
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: 4,
            left: 0,
            width: at(minute),
            height: 4,
            borderRadius: 2,
            backgroundColor: color.line,
          }}
        />
        {stops.map((s, i) => {
          const state = s.leaveMin <= minute ? 'done' : s.arriveMin <= minute ? 'current' : 'next';
          return (
            <View
              key={i}
              style={{
                position: 'absolute',
                top: 1,
                left: at(s.arriveMin + 4),
                width: DOT,
                height: DOT,
                borderRadius: theme.radius.full,
                transform: [{ translateX: -DOT / 2 }],
                backgroundColor:
                  state === 'done'
                    ? color.line
                    : state === 'current'
                      ? color.accent
                      : color.surface,
                ...(state === 'done'
                  ? {}
                  : state === 'current'
                    ? { borderWidth: 1.5, borderColor: color.line }
                    : { borderWidth: 2.5, borderColor: color.ink3 }),
              }}
            />
          );
        })}
        <View
          style={{
            position: 'absolute',
            top: -3,
            left: at(minute),
            width: NOW,
            height: NOW,
            borderRadius: theme.radius.full,
            transform: [{ translateX: -NOW / 2 }],
            backgroundColor: color.accent,
            borderWidth: 3,
            borderColor: color.marker,
            boxShadow: `0 0 0 1.5px ${color.line}, 0 0 0 5px ${withAlpha(color.accent, 0.3)}`,
          }}
        />
      </View>
      <Txt type="numeral" aria-hidden>
        {finish}
      </Txt>
    </View>
  );
}

export interface BoardProps extends StripProps {
  readonly status: StatusProps;
}

/**
 * The board (design/system/parts/route.js, `board`): whether one is on time,
 * and under it the Outing as a strip — progress always in sight (OUT-18).
 */
export function Board({ status, ...strip }: BoardProps) {
  const { space } = useTheme();
  return (
    <Pane
      kind="regular"
      style={{
        borderRadius: 24,
        paddingTop: space[8],
        paddingBottom: space[10],
        paddingHorizontal: space[12],
      }}
    >
      <Status {...status} />
      <Strip {...strip} />
    </Pane>
  );
}

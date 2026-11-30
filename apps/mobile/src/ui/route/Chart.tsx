import { Fragment } from 'react';
import type { ImageSourcePropType } from 'react-native';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { withAlpha } from '../theme/colour';
import { useTheme } from '../theme/theme';
import { Thumb } from './Thumb';

export interface ChartStop {
  readonly order: number;
  readonly name: string;
  /** Why the Place is on the Route, in the guide's words. */
  readonly why: string;
  /** The clock time of arrival, "15:10". */
  readonly arrive: string;
  /** Minutes from the top of the chart. */
  readonly arriveMin: number;
  readonly leaveMin: number;
  /** The leg that leads to this Place, in words: "4 min · 325 m". */
  readonly leg: string;
  readonly kind: string;
  readonly photo?: ImageSourcePropType | undefined;
}

export interface ChartProps {
  /** What the chart is, for a screen reader. */
  readonly label: string;
  readonly stops: readonly ChartStop[];
  /** The height of one minute. */
  readonly scale: number;
  /** Where the Outing is now, in minutes from the top; nothing is passed for a plan. */
  readonly minute?: number;
  /** The last minute drawn. */
  readonly until: number;
  /**
   * A Place that was skipped: it takes no time, so it is not a row; it is
   * named, struck out, in the leg that goes round it, before the Place `before`.
   */
  readonly skipped?: {
    readonly order: number;
    readonly name: string;
    readonly before: number;
    readonly word: string;
  };
  /**
   * The start and the finish of the Route, as rows of their own. Without them
   * the chart is a window into the middle of an Outing.
   */
  readonly ends?: {
    /** Clock times. */
    readonly start: string;
    readonly finish: string;
    /** The place the Outing leaves from and comes back to. */
    readonly name: string;
    /** The words beside it: "leave", "back". */
    readonly leave: string;
    readonly back: string;
    /** The leg from the last Place back, in words. */
    readonly backLeg: string;
  };
  /** The length of the Route in minutes; the finish row stands at it. `until` by default. */
  readonly total?: number;
}

/** Room above the first minute, for the leg that leads to the first row. */
const TOP = 22;
const DWELL = 24;
const DWELL_COLUMN = 30;
const LEG_INSET = 6;
const LEG_LEAST = 14;
const ROUND_LEAST = 44;
const SKIP_DISC = 16;
const SQUARE = { width: 24, height: 20 } as const;
/**
 * The column of clock times. The design gives it 46 points; the numerals of
 * the product's face need a few more for "15:00" not to break.
 */
const TIME_COLUMN = 52;

/**
 * The chart of a Route (design/system/parts/route.js, `chart`): every minute
 * takes the same height, so a glance down it is a glance along the
 * afternoon. What has been visited takes the colour of the line; the Place
 * one is at takes the accent and a ring.
 */
export function Chart({
  label,
  stops,
  scale,
  minute,
  until,
  skipped,
  ends,
  total = until,
}: ChartProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const sun = theme.scheme === 'sun';
  const y = (m: number) => Math.round(m * scale);
  const timeColumn = theme.scaled(TIME_COLUMN, 'body');
  const legLeft = timeColumn + DWELL_COLUMN + LEG_INSET;
  const shown = stops.filter((s) => s.arriveMin <= until);
  const last = Math.min(until, total);
  const height = y(last) + TOP + 26;
  const finished = ends !== undefined && until >= total;

  const clock = (time: string) => (
    <View style={{ width: timeColumn, paddingRight: space[8] }}>
      <Txt type="bodyStrong" numberOfLines={1} style={{ textAlign: 'right' }}>
        {time}
      </Txt>
    </View>
  );

  const endRow = (key: string, top: number, time: string, word: string) =>
    ends === undefined ? null : (
      <View
        key={key}
        role="listitem"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top,
          minHeight: 20,
          flexDirection: 'row',
          alignItems: 'flex-start',
        }}
      >
        {clock(time)}
        <View style={{ width: DWELL_COLUMN, alignItems: 'center' }}>
          <View
            style={{
              width: SQUARE.width,
              height: SQUARE.height,
              borderRadius: theme.radius.xs,
              backgroundColor: color.ink,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="station" tone="surface" size={14} />
          </View>
        </View>
        <Txt type="bodyStrong" numberOfLines={1} style={{ flex: 1, paddingLeft: space[8] }}>
          {ends.name}
          <Txt type="label" tone="ink2">{`  ${word}`}</Txt>
        </Txt>
      </View>
    );

  const leg = (key: string, top: number, legHeight: number, words: string, lift = 0) =>
    legHeight >= LEG_LEAST ? (
      <View
        key={key}
        style={{
          position: 'absolute',
          left: legLeft,
          top: top - lift,
          height: legHeight,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[4],
        }}
      >
        <Icon name="walk" tone="ink2" size={14} />
        <Txt type="caption" tone="ink2" numberOfLines={1}>
          {words}
        </Txt>
      </View>
    ) : null;
  const lastLeave = shown[shown.length - 1]?.leaveMin ?? 0;

  const spine = {
    position: 'absolute',
    top: TOP,
    left: timeColumn + DWELL_COLUMN / 2 - 2,
    width: 4,
    borderRadius: 2,
  } as const;

  const legs = shown.map((s, i) => {
    const leave = i === 0 ? 0 : (shown[i - 1]?.leaveMin ?? 0);
    const top = y(leave) + TOP;
    const legHeight = y(s.arriveMin) - y(leave);
    const round = skipped?.before === s.order && legHeight >= ROUND_LEAST;
    return (
      <Fragment key={`leg-${s.order}`}>
        {leg('leg', top, legHeight, s.leg, round ? 9 : 0)}
        {round ? (
          <View
            style={{
              position: 'absolute',
              left: legLeft,
              right: 0,
              top: top + Math.round(legHeight / 2) + 1,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[4],
            }}
          >
            <View
              style={{
                width: SKIP_DISC,
                height: SKIP_DISC,
                borderRadius: theme.radius.full,
                borderWidth: 1.5,
                borderColor: color.ink3,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Txt
                type="numeral"
                tone="ink2"
                style={{
                  fontSize: (theme.text('numeral').fontSize ?? 0) * 0.8,
                  lineHeight: SKIP_DISC - 3,
                }}
              >
                {skipped.order}
              </Txt>
            </View>
            <Txt type="caption" tone="ink2" numberOfLines={1} style={{ flexShrink: 1 }}>
              <Txt type="caption" tone="ink2" style={{ textDecorationLine: 'line-through' }}>
                {skipped.name}
              </Txt>
              {` · ${skipped.word}`}
            </Txt>
          </View>
        ) : null}
      </Fragment>
    );
  });

  return (
    <View style={{ position: 'relative', height }}>
      <View
        style={[
          spine,
          { height: y(last), backgroundColor: sun ? color.ink3 : withAlpha(color.ink, 0.16) },
        ]}
      />
      {minute === undefined ? null : (
        <View style={[spine, { height: y(Math.min(minute, last)), backgroundColor: color.line }]} />
      )}
      {legs}
      {finished ? leg('leg-back', y(lastLeave) + TOP, y(total) - y(lastLeave), ends.backLeg) : null}
      <View
        role="list"
        aria-label={label}
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
      >
        {ends === undefined ? null : endRow('start', TOP - 19, ends.start, ends.leave)}
        {shown.map((s) => {
          const state =
            minute === undefined
              ? 'next'
              : s.leaveMin <= minute
                ? 'done'
                : s.arriveMin <= minute
                  ? 'current'
                  : 'next';
          const dwell =
            state === 'done'
              ? { backgroundColor: color.line }
              : state === 'current'
                ? {
                    backgroundColor: color.accent,
                    boxShadow: sun
                      ? `0 0 0 2px ${color.ink}`
                      : `0 0 0 4px ${withAlpha(color.accent, 0.28)}`,
                  }
                : { backgroundColor: color.ink };
          const numberTone =
            state === 'done' ? 'marker' : state === 'current' ? 'onAccent' : 'surface';
          return (
            <View
              key={s.order}
              role="listitem"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: y(s.arriveMin) + TOP,
                height: y(s.leaveMin) - y(s.arriveMin),
                flexDirection: 'row',
                alignItems: 'flex-start',
              }}
            >
              {clock(s.arrive)}
              <View style={{ width: DWELL_COLUMN, height: '100%', alignItems: 'center' }}>
                <View
                  style={[
                    {
                      width: DWELL,
                      height: '100%',
                      borderRadius: DWELL / 2,
                      alignItems: 'center',
                    },
                    dwell,
                  ]}
                >
                  <View style={{ height: 22, justifyContent: 'center' }}>
                    <Txt type="numeral" tone={numberTone}>
                      {s.order}
                    </Txt>
                  </View>
                </View>
              </View>
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: '100%',
                  paddingLeft: space[8],
                  overflow: 'hidden',
                  // What the minutes of the row leave no room for wraps into a
                  // column beyond the row and is cut off: whole lines only.
                  flexWrap: 'wrap',
                }}
              >
                <Txt type="row" numberOfLines={2} style={{ width: '100%' }}>
                  {s.name}
                </Txt>
                <Txt type="guideAside" tone="ink2" numberOfLines={1} style={{ width: '100%' }}>
                  {s.why}
                </Txt>
              </View>
              <Thumb
                photo={s.photo}
                kind={s.kind}
                size={44}
                style={{ top: 2, marginLeft: space[8] }}
              />
            </View>
          );
        })}
        {finished ? endRow('finish', y(total) + TOP + 1, ends.finish, ends.back) : null}
      </View>
    </View>
  );
}

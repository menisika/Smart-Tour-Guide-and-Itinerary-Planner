import type { ReactNode } from 'react';
import { Image, View, type ImageSourcePropType, type TextStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { FILL, weight } from '../layout/face';
import { withAlpha } from '../theme/colour';
import { ThemeProvider, useTheme } from '../theme/theme';

/**
 * The system's own clock of the lock screen. It is the system's type, not the
 * product's, so its size belongs to no role of the type scale.
 */
const CLOCK = {
  ios: { top: 96, size: 92, line: 96, weight: 600, tracking: -2.76 },
  android: { top: 84, size: 76, line: 80, weight: 400, tracking: 0, side: 28 },
} as const;

/** Where the system puts the stack of what the applications show. */
const STACK = { iosSide: 10, iosBottom: 96, androidTop: 232 } as const;
const ISLAND = { top: 11, width: 236, height: 36, disc: 22, side: 10 } as const;
const CARD_CORNER = { ios: 26, android: 28 } as const;
const CARD_PAD = 14;
const NEXT_DISC = 32;
const THUMB = { side: 48, corner: 10 } as const;
const KEY = { side: 48, main: 72, icon: 28, iconMain: 34, iconAndroid: 22 } as const;
const BAR = { track: 5, notice: 6, between: 3, corner: 3 } as const;
const LAMP = 10;
const STRIP = {
  apart: 9,
  height: 12,
  rail: 4,
  dot: 10,
  dotTop: 1,
  now: 18,
  nowTop: -3,
  ring: 3,
} as const;
const APP_DISC = { side: 20, icon: 13 } as const;
const DIM = { track: 0.26, segment: 0.24, key: 0.12 } as const;

export interface LockScreenProps {
  /** The time on the clock: "14:29". */
  readonly clock: string;
  /** The name of the application, as the system shows it. */
  readonly app: string;
  /** Whether one is on time, in a word. */
  readonly status: string;
  /** "finish at 16:45". */
  readonly finish: string;
  readonly next: {
    readonly order: number;
    /** "Next · 14:38". */
    readonly lead: string;
    readonly name: string;
    /** How far it is: "122 m". */
    readonly distance: string;
  };
  /** Android's notification: its title and its line ("Next: …", "122 m · 2 min · finish at 16:45"). */
  readonly notice: { readonly title: string; readonly line: string };
  /** The Outing to scale, in minutes from its start. */
  readonly progress: {
    readonly start: string;
    readonly finish: string;
    readonly total: number;
    readonly minute: number;
    readonly stops: readonly { readonly arriveMin: number; readonly leaveMin: number }[];
    /** What the strip says to a screen reader: "1 / 11, 14:00 – 16:45". */
    readonly label: string;
  };
  /** The Story, as the system's own "now playing" shows it. */
  readonly track: {
    readonly title: string;
    readonly subtitle: string;
    readonly photo: ImageSourcePropType;
    readonly elapsed: string;
    readonly total: string;
    /** How much is played, from 0 to 1. */
    readonly played: number;
  };
}

/**
 * The Outing on a locked phone (NFR-25, OUT-5): everything a glance needs, and
 * the keys of the Story, without unlocking. On iOS: a Live Activity of our
 * layout, the Dynamic Island and the system's "now playing"; on Android: a
 * Live Update and media controls, the system's templates. The lock screen is
 * dark whatever the theme: it stands for the person's own wallpaper.
 */
export function LockScreen(props: LockScreenProps) {
  const outer = useTheme();
  return (
    <ThemeProvider scheme="dark" system={outer.system} textScale={outer.textScale}>
      {outer.system === 'android' ? <AndroidLock {...props} /> : <IosLock {...props} />}
    </ThemeProvider>
  );
}

function Clock({ time }: { readonly time: string }) {
  const theme = useTheme();
  const android = theme.system === 'android';
  const c = android ? CLOCK.android : CLOCK.ios;
  const style: TextStyle = {
    ...weight(c.weight),
    fontSize: theme.scaled(c.size, 'clockXl'),
    lineHeight: theme.scaled(c.line, 'clockXl'),
    letterSpacing: c.tracking,
    textAlign: android ? 'left' : 'center',
  };
  return (
    <View
      style={{
        position: 'absolute',
        left: android ? CLOCK.android.side : 0,
        right: 0,
        top: c.top,
      }}
    >
      <Txt type="clockXl" style={style}>
        {time}
      </Txt>
    </View>
  );
}

function Ground({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  return <View style={[FILL, { backgroundColor: theme.color.mGround }]}>{children}</View>;
}

function Card({ children, gap = 0 }: { readonly children: ReactNode; readonly gap?: number }) {
  const theme = useTheme();
  const android = theme.system === 'android';
  return (
    <View
      style={{
        gap,
        paddingTop: android ? theme.space[16] : CARD_PAD,
        paddingHorizontal: theme.space[16],
        paddingBottom: android ? theme.space[16] : theme.space[12],
        borderRadius: android ? CARD_CORNER.android : CARD_CORNER.ios,
        backgroundColor: theme.color.surface2,
      }}
    >
      {children}
    </View>
  );
}

function Disc({ side, children }: { readonly side: number; readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        backgroundColor: theme.color.accent,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </View>
  );
}

function IosLock({ clock, app, status, finish, next, progress, track }: LockScreenProps) {
  const theme = useTheme();
  const { space, color } = theme;
  return (
    <Ground>
      <View
        aria-hidden
        style={{
          position: 'absolute',
          top: ISLAND.top,
          alignSelf: 'center',
          width: ISLAND.width,
          height: ISLAND.height,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[8],
          paddingHorizontal: ISLAND.side,
          borderRadius: ISLAND.height / 2,
          backgroundColor: color.photoMin,
        }}
      >
        <Disc side={ISLAND.disc}>
          <Txt type="numeral" tone="onAccent">
            {next.order}
          </Txt>
        </Disc>
        <Txt type="caption" style={{ flex: 1 }}>
          {next.distance}
        </Txt>
        <Txt type="caption" tone="accent" style={weight(700)}>
          {status}
        </Txt>
      </View>
      <Clock time={clock} />
      <View
        style={{
          position: 'absolute',
          left: STACK.iosSide,
          right: STACK.iosSide,
          bottom: STACK.iosBottom,
          gap: space[8],
        }}
      >
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[8] }}>
            <Lamp />
            <Txt type="labelStrong">{status}</Txt>
            <Txt type="label" tone="ink2" style={[weight(500), { flex: 1 }]} numberOfLines={1}>
              {finish}
            </Txt>
            <Txt type="numeral" tone="ink2">
              {app}
            </Txt>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[10],
              marginTop: space[10],
            }}
          >
            <Disc side={NEXT_DISC}>
              <Txt type="numeral" tone="onAccent">
                {next.order}
              </Txt>
            </Disc>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt type="caption" tone="ink2" style={weight(500)}>
                {next.lead}
              </Txt>
              <Txt type="row" numberOfLines={1}>
                {next.name}
              </Txt>
            </View>
            <Txt type="clockM">{next.distance}</Txt>
          </View>
          <Strip {...progress} />
        </Card>
        <Card>
          <Track {...track} />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[8],
              marginTop: space[10],
            }}
          >
            <Txt type="micro" tone="ink2">
              {track.elapsed}
            </Txt>
            <View
              style={{
                flex: 1,
                height: BAR.track,
                borderRadius: BAR.corner,
                overflow: 'hidden',
                backgroundColor: withAlpha(color.photoMax, DIM.track),
              }}
            >
              <View
                style={{
                  width: `${Math.round(track.played * 100)}%`,
                  height: '100%',
                  borderRadius: BAR.corner,
                  backgroundColor: color.photoMax,
                }}
              />
            </View>
            <Txt type="micro" tone="ink2">
              {track.total}
            </Txt>
          </View>
          <Keys />
        </Card>
      </View>
    </Ground>
  );
}

function AndroidLock({ clock, app, status, notice, progress, track }: LockScreenProps) {
  const theme = useTheme();
  const { space, color } = theme;
  const { stops, minute } = progress;
  const done = stops.filter((s) => s.leaveMin <= minute).length;
  return (
    <Ground>
      <Clock time={clock} />
      <View
        style={{
          position: 'absolute',
          left: space[12],
          right: space[12],
          top: STACK.androidTop,
          gap: space[8],
        }}
      >
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[8] }}>
            <Disc side={APP_DISC.side}>
              <Icon name="walk" size={APP_DISC.icon} tone="onAccent" />
            </Disc>
            <Txt type="caption" tone="ink2" style={weight(400)}>
              {`${app} · ${status}`}
            </Txt>
          </View>
          <Txt type="bodyStrong" style={{ marginTop: space[8] }}>
            {notice.title}
          </Txt>
          <Txt type="body" tone="ink2" style={weight(400)}>
            {notice.line}
          </Txt>
          <View
            role="img"
            aria-label={progress.label}
            style={{ flexDirection: 'row', gap: BAR.between, marginTop: space[12] }}
          >
            {stops.map((s, i) => {
              const span = s.leaveMin - (i === 0 ? 0 : (stops[i - 1]?.leaveMin ?? 0));
              const dim = withAlpha(color.photoMax, DIM.segment);
              return (
                <View
                  key={s.arriveMin}
                  style={{
                    flex: span,
                    height: BAR.notice,
                    borderRadius: BAR.corner,
                    overflow: 'hidden',
                    backgroundColor: i < done ? color.accent : dim,
                  }}
                >
                  {i === done ? (
                    <View style={{ width: '50%', height: '100%', backgroundColor: color.accent }} />
                  ) : null}
                </View>
              );
            })}
          </View>
        </Card>
        <Card>
          <Track {...track} />
          <Keys />
        </Card>
      </View>
    </Ground>
  );
}

function Lamp() {
  const theme = useTheme();
  return (
    <View
      aria-hidden
      style={{
        width: LAMP,
        height: LAMP,
        borderRadius: LAMP / 2,
        backgroundColor: theme.color.accent,
        boxShadow: `0 0 0 4px ${withAlpha(theme.color.accent, 0.3)}`,
      }}
    />
  );
}

function Track({ title, subtitle, photo }: LockScreenProps['track']) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[12] }}>
      <Image
        source={photo}
        aria-hidden
        alt=""
        resizeMode="cover"
        style={{ width: THUMB.side, height: THUMB.side, borderRadius: THUMB.corner }}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="bodyStrong" numberOfLines={1} style={weight(600)}>
          {title}
        </Txt>
        <Txt type="label" tone="ink2" style={weight(400)}>
          {subtitle}
        </Txt>
      </View>
    </View>
  );
}

/** The keys of the system's media controls: drawn, not ours to name. */
function Keys() {
  const theme = useTheme();
  const { color } = theme;
  const android = theme.system === 'android';
  const keys: readonly IconName[] = ['back10', 'pause', 'next'];
  return (
    <View
      aria-hidden
      style={{
        flexDirection: 'row',
        justifyContent: android ? 'flex-start' : 'center',
        gap: android ? theme.space[8] : theme.space[24],
        marginTop: android ? theme.space[8] : theme.space[4],
      }}
    >
      {keys.map((name, i) => {
        const main = i === 1;
        return (
          <View
            key={name}
            style={{
              width: android && main ? KEY.main : KEY.side,
              height: KEY.side,
              borderRadius: KEY.side / 2,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: android
                ? main
                  ? color.accent
                  : withAlpha(color.photoMax, DIM.key)
                : 'transparent',
            }}
          >
            <Icon
              name={name}
              tone={android && main ? 'onAccent' : 'ink'}
              size={android ? KEY.iconAndroid : main ? KEY.iconMain : KEY.icon}
            />
          </View>
        );
      })}
    </View>
  );
}

/** The whole Outing as a strip to scale: Places as dots, "now" as a light. */
function Strip({ start, finish, total, minute, stops, label }: LockScreenProps['progress']) {
  const theme = useTheme();
  const { color, space } = theme;
  const x = (m: number) => `${((m / total) * 100).toFixed(2)}%` as const;
  return (
    <View
      role="img"
      aria-label={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: STRIP.apart, marginTop: space[10] }}
    >
      <Txt type="numeral" tone="ink2" style={weight(700)}>
        {start}
      </Txt>
      <View style={{ flex: 1, height: STRIP.height }}>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: STRIP.rail,
            height: STRIP.rail,
            borderRadius: STRIP.rail / 2,
            backgroundColor: withAlpha(color.photoMax, DIM.segment),
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 4,
            height: 4,
            width: x(minute),
            borderRadius: 2,
            backgroundColor: color.accent,
          }}
        />
        {stops.map((s) => {
          const passed = s.leaveMin <= minute;
          const here = !passed && s.arriveMin <= minute;
          return (
            <View
              key={s.arriveMin}
              style={{
                position: 'absolute',
                top: STRIP.dotTop,
                left: x(s.arriveMin + 4),
                width: STRIP.dot,
                height: STRIP.dot,
                marginLeft: -STRIP.dot / 2,
                borderRadius: STRIP.dot / 2,
                backgroundColor: passed || here ? color.accent : color.surface2,
                ...(passed || here
                  ? {}
                  : { boxShadow: `inset 0 0 0 2.5px ${withAlpha(color.photoMax, 0.5)}` }),
              }}
            />
          );
        })}
        <View
          style={{
            position: 'absolute',
            top: STRIP.nowTop,
            left: x(minute),
            width: STRIP.now,
            height: STRIP.now,
            marginLeft: -STRIP.now / 2,
            borderRadius: STRIP.now / 2,
            borderWidth: STRIP.ring,
            borderColor: color.photoMax,
            backgroundColor: color.accent,
          }}
        />
      </View>
      <Txt type="numeral" tone="ink2" style={weight(700)}>
        {finish}
      </Txt>
    </View>
  );
}

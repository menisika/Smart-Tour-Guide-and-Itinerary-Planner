import type { Locale } from '@promenade/i18n';
import { useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';

import { Txt } from '../base/Txt';
import { MeDot } from '../map/MeDot';
import { PinBadge } from '../map/PinBadge';
import { ClockMark, StopDisc, Terminus } from '../map/PlanMarks';
import { withAlpha } from '../theme/colour';
import { ThemeProvider, useTheme } from '../theme/theme';
import { format } from './format';
import { outingNow, route, sample } from './sample';
import type { Specimen } from './specimen';

const WORDS = {
  ru: { theLine: 'Линия прогулки', osm: '© OpenStreetMap' },
  en: { theLine: 'The line of the outing', osm: '© OpenStreetMap' },
} as const satisfies Record<Locale, Record<string, string>>;

/**
 * The map behind a specimen is a picture (Stage.tsx) of 824 × 840 pixels,
 * drawn to cover the stage. These are points of that picture: the centres of
 * the stops drawn in it, and points of its line. The markers stand on them,
 * so that they sit on the picture's own line; the live map is another work
 * package.
 */
const PICTURE = { width: 824, height: 840 } as const;
type Point = readonly [number, number];
const DISCS: Readonly<Record<number, Point>> = {
  2: [108.8, 544.6],
  3: [198.1, 488.8],
  4: [411.3, 419.5],
  6: [788.8, 106.1],
};
/** On the line, a little before the second stop, where the person is; clear of its badge. */
const HERE: Point = [80, 622];
/** On the line, towards the third stop: the way the person faces. */
const AHEAD: Point = [226, 543];
/** On the line between the fourth stop and the sixth. */
const HALF_HOUR: Point = [322, 236];
/** On the line beyond the sixth stop. */
const SKIPPED: Point = [464, 120];
/** Where the line leaves the picture, towards the start. */
const START: Point = [40, 643];

/** Places the markers over the picture of the map, wherever it is drawn and however large. */
function OverMap({
  label,
  children,
}: {
  readonly label: string;
  readonly children: (at: (point: Point) => { left: number; top: number }) => ReactNode;
}) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const scale = Math.max(box.width / PICTURE.width, box.height / PICTURE.height);
  const dx = (box.width - PICTURE.width * scale) / 2;
  const dy = (box.height - PICTURE.height * scale) / 2;
  const at = ([x, y]: Point) => ({ left: dx + x * scale, top: dy + y * scale });
  return (
    <View
      role="img"
      aria-label={label}
      onLayout={(event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setBox({ width, height });
      }}
      style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
    >
      {box.width === 0 ? null : children(at)}
    </View>
  );
}

/** Stands a marker with its centre on a point. */
function Centred({
  at,
  size,
  children,
}: {
  readonly at: { left: number; top: number };
  readonly size: { readonly width: number; readonly height: number };
  readonly children: ReactNode;
}) {
  return (
    <View
      style={{
        position: 'absolute',
        left: at.left - size.width / 2,
        top: at.top - size.height / 2,
        width: size.width,
        height: size.height,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </View>
  );
}

/** The attribution of the map: always in sight (ADR-0008, point 6). */
function Attribution({ lang }: { readonly lang: Locale }) {
  const theme = useTheme();
  const sun = theme.scheme === 'sun';
  return (
    <View
      style={{
        position: 'absolute',
        right: theme.space[12],
        bottom: 8,
        paddingVertical: theme.space[2],
        paddingHorizontal: theme.space[6],
        borderRadius: theme.radius.xs,
        backgroundColor: sun ? theme.color.surface : withAlpha(theme.color.surface, 0.82),
      }}
    >
      <Txt type="micro" tone={sun ? 'ink' : 'ink2'}>
        {WORDS[lang].osm}
      </Txt>
    </View>
  );
}

const DISC = { width: 32, height: 32 } as const;
const MARK = { width: 48, height: 24 } as const;
const PIN = { width: 80, height: 40 } as const;
const ME = { width: 24, height: 24 } as const;

/** The degrees clockwise from the top of the screen of the way from one point to another. */
function bearing([x1, y1]: Point, [x2, y2]: Point): number {
  return (Math.atan2(x2 - x1, y1 - y2) * 180) / Math.PI;
}

function Walk({ lang, variant }: { readonly lang: Locale; readonly variant: string }) {
  const here = outingNow.stop;
  const next = outingNow.next;
  const herePoint = DISCS[here.order];
  const nextPoint = DISCS[next.order];
  return (
    <>
      <OverMap label={WORDS[lang].theLine}>
        {(at) => (
          <>
            {herePoint === undefined ? null : (
              <Centred at={at(herePoint)} size={PIN}>
                <PinBadge order={here.order} kind={here.kind} state="current" />
              </Centred>
            )}
            {nextPoint === undefined ? null : (
              <Centred at={at(nextPoint)} size={PIN}>
                <PinBadge order={next.order} kind={next.kind} />
              </Centred>
            )}
            <Centred at={at(HERE)} size={ME}>
              <MeDot heading={bearing(HERE, AHEAD)} unsure={variant === 'unsure'} />
            </Centred>
          </>
        )}
      </OverMap>
      <Attribution lang={lang} />
    </>
  );
}

/** The saver mode: panes are solid and nothing moves, on top of the theme the page shows. */
function Saver({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <ThemeProvider scheme={theme.scheme} system={theme.system} textScale={theme.textScale} saver>
      {children}
    </ThemeProvider>
  );
}

export const markerSpecimens: readonly Specimen[] = [
  {
    id: 'markers-plan',
    backdrop: 'map',
    render: ({ lang }) => {
      const { skipped } = sample.recalculated;
      const current = outingNow.next.order;
      return (
        <>
          <OverMap label={WORDS[lang].theLine}>
            {(at) => (
              <>
                <Centred at={at(HALF_HOUR)} size={MARK}>
                  <ClockMark time={format.clockPlus(route.start, 60)} />
                </Centred>
                <Centred at={at(START)} size={{ width: 16, height: 16 }}>
                  <View style={{ position: 'absolute', left: 0, top: -2 }}>
                    <Terminus name={route.startShort[lang]} />
                  </View>
                </Centred>
                <Centred at={at(SKIPPED)} size={DISC}>
                  <StopDisc order={skipped.order} state="skipped" />
                </Centred>
                {Object.entries(DISCS).map(([order, point]) => {
                  const n = Number(order);
                  return (
                    <Centred key={order} at={at(point)} size={DISC}>
                      <StopDisc
                        order={n}
                        state={n < current ? 'done' : n === current ? 'current' : 'next'}
                      />
                    </Centred>
                  );
                })}
              </>
            )}
          </OverMap>
          <Attribution lang={lang} />
        </>
      );
    },
  },
  {
    id: 'markers-walk',
    backdrop: 'map',
    render: ({ lang, variant }) =>
      variant === 'saver' ? (
        <Saver>
          <Walk lang={lang} variant={variant} />
        </Saver>
      ) : (
        <Walk lang={lang} variant={variant} />
      ),
  },
];

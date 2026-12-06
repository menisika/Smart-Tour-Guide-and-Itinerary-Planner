import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { View, type ImageSourcePropType, type LayoutChangeEvent } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { FigureText } from './FigureText';
import { Thumb } from './Thumb';

export interface VariantProps {
  /** Its character, in a word: "With the guide". */
  readonly name: string;
  /** Why it is that, in the guide's words. */
  readonly why: string;
  /** "14:00 — 16:45". */
  readonly times: string;
  /** "11 places · 5.7 km". */
  readonly facts: string;
  /** "15 min to spare". */
  readonly reserve: string;
  /** Its Places in order. */
  readonly places: readonly {
    readonly kind: string;
    readonly photo?: ImageSourcePropType | undefined;
  }[];
  readonly chosen: boolean;
  readonly onPress?: () => void;
}

/** How many Places are shown as photographs; the rest are a count. */
const SHOWN = 7;
const PHOTO = 30;
const MARK = 22;
/** The sign before a measure of the Route. */
const SIGN = 13;

/**
 * The head of every card of one list in the same form: where the times of
 * one card do not fit beside its name, the times of all go under the names,
 * so that the eye finds them in one place from card to card.
 */
interface Heads {
  readonly stacked: boolean;
  /** Whether the name and the times of a card fit side by side; null as it goes. */
  readonly report: (card: string, fits: boolean | null) => void;
}
const HeadsContext = createContext<Heads | null>(null);

/** The width a laid-out view takes. */
const widthOf = (event: LayoutChangeEvent) => event.nativeEvent.layout.width;

/**
 * Whether the name and the times of a card fit side by side, measured in
 * either form: each text keeps its own width in both, so the answer does not
 * change with the form it chooses.
 */
function useHead(gap: number, reserved: number) {
  const card = useId();
  const heads = useContext(HeadsContext);
  const [row, setRow] = useState<number | null>(null);
  const [name, setName] = useState<number | null>(null);
  const [times, setTimes] = useState<number | null>(null);
  const fits =
    row === null || name === null || times === null
      ? null
      : name + gap + times <= row - reserved + 0.5;
  const report = heads?.report;
  useEffect(() => {
    if (report === undefined || fits === null) return undefined;
    report(card, fits);
    return () => {
      report(card, null);
    };
  }, [report, card, fits]);
  return {
    stacked: heads === null ? fits === false : heads.stacked,
    onRow: (event: LayoutChangeEvent) => {
      setRow(widthOf(event));
    },
    onName: (event: LayoutChangeEvent) => {
      setName(widthOf(event));
    },
    onTimes: (event: LayoutChangeEvent) => {
      setTimes(widthOf(event));
    },
  };
}

/**
 * One of the Routes offered (RTE-7; design/system/parts/route.js, `variant`):
 * its character, why, its two times, its Places as photographs and its
 * measures. The chosen one carries a tick as well as a ring.
 */
export function Variant({
  name,
  why,
  times,
  facts,
  reserve,
  places,
  chosen,
  onPress,
}: VariantProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const shown = places.slice(0, SHOWN);
  const more = places.length - shown.length;
  // The right of the head is the mark's.
  const head = useHead(space[8], space[32]);
  const ring = chosen
    ? `inset 0 0 0 2px ${color.accentInk}`
    : theme.scheme === 'sun'
      ? `inset 0 0 0 1.5px ${color.ink}`
      : undefined;

  return (
    <Touch
      role="radio"
      aria-checked={chosen}
      {...(onPress === undefined ? {} : { onPress })}
      style={{
        paddingVertical: space[10],
        paddingHorizontal: space[12],
        borderRadius: theme.radius.m,
        backgroundColor: color.surface2,
        ...(ring === undefined ? {} : { boxShadow: ring }),
      }}
    >
      <View
        onLayout={head.onRow}
        style={
          head.stacked
            ? { alignItems: 'flex-start', paddingRight: space[32] }
            : {
                flexDirection: 'row',
                // Until it is measured, times that do not fit go under the name:
                // a name is never broken inside a word.
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                columnGap: space[8],
                paddingRight: space[32],
              }
        }
      >
        <Txt type="bodyStrong" onLayout={head.onName}>
          {name}
        </Txt>
        <View onLayout={head.onTimes}>
          <FigureText>{times}</FigureText>
        </View>
      </View>
      <Txt type="guideAside" tone="ink2" style={{ marginTop: space[2] }}>
        {why}
      </Txt>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: space[10], marginTop: space[8] }}
      >
        {/*
          The signs of the stops give way where the card is narrow: they are cut
          at the right, and the count of the others and the measures stay whole.
        */}
        <View
          aria-hidden
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' }}
        >
          <View
            style={{
              flexShrink: 1,
              minWidth: 0,
              flexDirection: 'row',
              alignItems: 'center',
              overflow: 'hidden',
              // Room for the ring each disc draws round itself.
              paddingVertical: space[2],
              paddingLeft: space[2],
            }}
          >
            {shown.map((place, i) => (
              <Thumb
                key={i}
                photo={place.photo}
                kind={place.kind}
                size={PHOTO}
                round
                ring={color.surface2}
                // Each disc lies a little over the next; the last one over nothing, and is whole.
                {...(i < shown.length - 1 ? { style: { marginRight: -space[6] } } : {})}
              />
            ))}
          </View>
          {more > 0 ? (
            <View
              style={{
                flexShrink: 0,
                width: PHOTO,
                height: PHOTO,
                borderRadius: theme.radius.full,
                backgroundColor: color.ink,
                boxShadow: `0 0 0 2px ${color.surface2}`,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Txt type="micro" tone="surface">
                {`+${more}`}
              </Txt>
            </View>
          ) : null}
        </View>
        <View style={{ flexShrink: 0, alignItems: 'flex-end', gap: space[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            <Icon name="walk" tone="ink2" size={SIGN} />
            <Txt type="caption" tone="ink2">
              {facts}
            </Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            <Icon name="timer" tone="accentInk" size={SIGN} />
            <Txt type="caption" tone="accentInk">
              {reserve}
            </Txt>
          </View>
        </View>
      </View>
      <View
        aria-hidden
        style={{
          position: 'absolute',
          right: space[10],
          top: space[8],
          width: MARK,
          height: MARK,
          borderRadius: theme.radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          ...(chosen
            ? { backgroundColor: color.accent }
            : { borderWidth: 2, borderColor: color.ink3 }),
        }}
      >
        {chosen ? <Icon name="check" tone="onAccent" size={14} /> : null}
      </View>
    </Touch>
  );
}

/** The Routes offered, as one choice. */
export function Variants({
  label,
  children,
}: {
  /** What is being chosen, for a screen reader. */
  readonly label: string;
  readonly children: ReactNode;
}) {
  const { space } = useTheme();
  const [misfits, setMisfits] = useState<ReadonlySet<string>>(new Set());
  const report = useCallback((card: string, fits: boolean | null) => {
    setMisfits((now) => {
      if (now.has(card) === (fits === false)) return now;
      const next = new Set(now);
      if (fits === false) next.add(card);
      else next.delete(card);
      return next;
    });
  }, []);
  const heads = useMemo(() => ({ stacked: misfits.size > 0, report }), [misfits, report]);
  return (
    <HeadsContext.Provider value={heads}>
      <View role="radiogroup" aria-label={label} style={{ gap: space[8] }}>
        {children}
      </View>
    </HeadsContext.Provider>
  );
}

import { useCallback, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent, type ViewStyle } from 'react-native';

import { useTranslator, type Translator } from '../i18n/LocaleProvider';
import { Touch } from '../ui/base/Touch';
import { MeDot } from '../ui/map/MeDot';
import {
  CHOSEN_DISC,
  ChoiceDisc,
  STOP_DISC,
  StopDisc,
  TERMINUS_SQUARE,
  TerminusName,
  TerminusSquare,
} from '../ui/map/PlanMarks';
import { useTheme } from '../ui/theme/theme';
import type { MapArea, MapPosition, MapRoute, MapStop } from './map-view.types';
import {
  hiddenWords,
  routeCollection,
  type Obstacle,
  type RouteCollection,
  type StopMark,
  type TerminusMark,
} from './route-data';
import { nameSide, type Arranged, type Room, type Square } from './spread';

/**
 * The marks of the design system standing on the map: the numbered disc of a
 * stop and the dot of the person (`src/ui/map`, design/system/parts/map.js).
 * Both renderers stand the same marks on the map, each centred on its point.
 */

/**
 * What a screen reader says for a stop: its number on the Route, and its
 * Place. A Place that can be chosen beside the Route has no number: its name,
 * and whether it is the one chosen.
 */
export function stopLabel(t: Translator['t'], stop: MapStop): string {
  if (stop.sign === undefined) return t('map.stop', { order: stop.order, name: stop.label });
  return stop.state === 'current' ? t('map.chosen', { name: stop.label }) : stop.label;
}

/** The side of the disc a stop is drawn with, in points. */
function discSide(stop: MapStop): number {
  return stop.sign !== undefined && stop.state === 'current' ? CHOSEN_DISC : STOP_DISC;
}

/**
 * The disc of a stop in the square a finger or a pointer reaches it by. The
 * mark is 24 points across; the square is the target of any control where
 * the stops around leave room for it, and smaller — never under the least a
 * pointer needs — where they stand close (`spread.ts`).
 */
export function StopFace({ mark, side }: { readonly mark: StopMark; readonly side: number }) {
  return (
    <View
      style={{
        width: side,
        height: side,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {mark.stop.sign === undefined ? (
        // A stop of an option only offered is faint by its disc: its number is read as clearly.
        <StopDisc order={mark.stop.order} state={mark.stop.state ?? 'next'} faint={mark.faint} />
      ) : (
        <ChoiceDisc sign={mark.stop.sign} chosen={mark.stop.state === 'current'} />
      )}
    </View>
  );
}

/**
 * A stop on the map of the web: something to press when the screen listens,
 * with the focus ring and the answer to a press of every control, and a
 * named picture when it does not. A stop of an option only offered beside the
 * chosen one is a faint picture and no more: the list names the options, and a
 * screen reader would otherwise hear a "stop 1" of every option.
 */
export function StopOnMap({
  mark,
  side,
  onPress,
}: {
  readonly mark: StopMark;
  /** The side of its target, in points: what the arrangement of the marks leaves it. */
  readonly side: number;
  readonly onPress?: ((routeId: string, stopId: string) => void) | undefined;
}) {
  const { t } = useTranslator();
  const theme = useTheme();
  const label = stopLabel(t, mark.stop);

  if (mark.faint) {
    return (
      <View aria-hidden pointerEvents="none" testID="map-stop-faint">
        <StopFace mark={mark} side={side} />
      </View>
    );
  }
  if (onPress === undefined) {
    return (
      <View accessible role="img" aria-label={label} testID="map-stop">
        <StopFace mark={mark} side={side} />
      </View>
    );
  }
  return (
    <Touch
      accessibilityLabel={label}
      // Its target is the square the arrangement gives it, not the least of the system.
      fullTarget={false}
      onPress={() => {
        onPress(mark.routeId, mark.stop.id);
      }}
      // Round, as the mark is: the ring of the keyboard's focus follows it.
      style={{ width: side, height: side, borderRadius: theme.radius.full }}
      testID="map-stop"
    >
      <StopFace mark={mark} side={side} />
    </Touch>
  );
}

/** The person on the map: the dot of the design system, named for a screen reader. */
export function MeOnMap() {
  const { t } = useTranslator();
  return (
    <View accessible role="img" aria-label={t('map.me')} testID="map-me">
      <MeDot />
    </View>
  );
}

/** What a start or a finish is called on the map, and by a screen reader. */
export function terminusLabel(t: Translator['t'], end: TerminusMark['end']): string {
  return t(`map.terminus.${end}`);
}

/** How far the name beside the square may run before it is cut, in points. */
const NAME_ROOM = 200;

/** How far from the centre of the square its name begins, in points, with `space` between them. */
export const nameGap = (space: number) => TERMINUS_SQUARE / 2 + space;

/** How wide a letter of a name beside a square is taken to be before the name is drawn. */
const NAME_LETTER = 8.5;
/** Half the height of a line of a name beside a square. */
const NAME_HALF_HEIGHT = 10;
/** Half the side of the person's dot. */
const ME_HALF = 12;

/**
 * What a walking time written on the line must keep clear of: the disc of
 * every stop where it is drawn, every start and finish with room for its name
 * on either side, and the person.
 */
export function markObstacles({
  stops,
  arranged,
  termini,
  me,
  nameOf,
  gap,
}: {
  readonly stops: readonly StopMark[];
  readonly arranged: readonly (Arranged | undefined)[];
  readonly termini: readonly TerminusMark[];
  readonly me: MapPosition | null | undefined;
  /** The name written beside a start or a finish. */
  readonly nameOf: (end: TerminusMark['end']) => string;
  /** How far from the centre of a square its name begins. */
  readonly gap: number;
}): Obstacle[] {
  return [
    ...stops.map((mark, index) => ({
      position: mark.stop.position,
      offset: arranged[index]?.offset,
      halfWidth: discSide(mark.stop) / 2,
      halfHeight: discSide(mark.stop) / 2,
    })),
    ...termini.map((end) => ({
      position: end.position,
      halfWidth: gap + Math.min(NAME_ROOM, nameOf(end.end).length * NAME_LETTER),
      halfHeight: Math.max(TERMINUS_SQUARE / 2, NAME_HALF_HEIGHT),
    })),
    ...(me == null ? [] : [{ position: me, halfWidth: ME_HALF, halfHeight: ME_HALF }]),
  ];
}

/**
 * The lines of the Routes and their walking times, as both renderers draw
 * them: a time that would stand on a mark at this zoom is left out. The
 * collection changes only when which times are left out does, not on every
 * step of the zoom.
 */
export function useRouteCollection({
  routes,
  area,
  zoom,
  stops,
  arranged,
  termini,
  me,
}: {
  readonly routes: readonly MapRoute[] | undefined;
  readonly area?: MapArea | null | undefined;
  readonly zoom: number | null;
  readonly stops: readonly StopMark[];
  readonly arranged: readonly (Arranged | undefined)[];
  readonly termini: readonly TerminusMark[];
  readonly me: MapPosition | null | undefined;
}): RouteCollection {
  const { t } = useTranslator();
  const { space } = useTheme();
  const gap = nameGap(space[6]);
  const hidden = useMemo(
    () =>
      [
        ...hiddenWords(
          routes,
          zoom,
          markObstacles({
            stops,
            arranged,
            termini,
            me,
            nameOf: (end) => terminusLabel(t, end),
            gap,
          }),
        ),
      ].join('\n'),
    [routes, zoom, stops, arranged, termini, me, t, gap],
  );
  return useMemo(
    () => routeCollection({ routes, area, hidden: new Set(hidden.split('\n').filter(Boolean)) }),
    [routes, area, hidden],
  );
}

/** The size of a name as it is drawn, once it is: which side it goes on depends on how long it is. */
export function useNameBox(): {
  readonly size: { readonly width: number; readonly height: number } | null;
  readonly onLayout: (event: LayoutChangeEvent) => void;
} {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((held) => (held?.width === width && held.height === height ? held : { width, height }));
  }, []);
  return { size, onLayout };
}

/**
 * A start or a finish on the map of the web: the square of the design system
 * on the point, with its name beside it, above it or below it. Only the
 * square is the mark's box — the map judges whether a mark is in sight by
 * it —, and nothing of it takes a press: a stop near it stays as easy to
 * reach as any other.
 */
export function TerminusOnMap({
  end,
  around,
  room,
}: {
  readonly end: TerminusMark['end'];
  /** The stops near it as they are drawn: its name is written on the side they leave clear. */
  readonly around: readonly Square[];
  /** How far it stands from the edges of the map in sight, once the map knows. */
  readonly room?: Room | null;
}) {
  const { t } = useTranslator();
  const { space } = useTheme();
  const label = terminusLabel(t, end);
  const box = useNameBox();
  const side =
    box.size === null
      ? 'right'
      : nameSide(around, { gap: nameGap(space[6]), ...box.size }, room ?? null);
  const gap = TERMINUS_SQUARE + space[6];
  // The name's room is laid out on its side, as wide as a name may be; the name stands at its
  // edge next to the square, so that its own size, measured, decides the side.
  const across = side === 'above' || side === 'below';
  const place: ViewStyle = across
    ? {
        [side === 'above' ? 'bottom' : 'top']: gap,
        left: TERMINUS_SQUARE / 2 - NAME_ROOM / 2,
        width: NAME_ROOM,
        alignItems: 'center',
      }
    : {
        [side === 'left' ? 'right' : 'left']: gap,
        top: -space[12],
        bottom: -space[12],
        width: NAME_ROOM,
        justifyContent: 'center',
        alignItems: side === 'left' ? 'flex-end' : 'flex-start',
      };
  return (
    <View
      accessible
      role="img"
      aria-label={label}
      pointerEvents="none"
      testID="map-terminus"
      style={{ width: TERMINUS_SQUARE, height: TERMINUS_SQUARE }}
    >
      <TerminusSquare />
      <View
        aria-hidden
        testID="map-terminus-name"
        style={{
          position: 'absolute',
          ...place,
          // A name with no clear side is not shown; it is still laid out, so
          // that it is shown again once the stops or the edges leave room.
          opacity: side === 'none' ? 0 : 1,
        }}
      >
        <View onLayout={box.onLayout}>
          <TerminusName name={label} />
        </View>
      </View>
    </View>
  );
}

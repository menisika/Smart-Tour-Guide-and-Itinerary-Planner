import { View } from 'react-native';

import { useTranslator, type Translator } from '../i18n/LocaleProvider';
import { Touch } from '../ui/base/Touch';
import { MeDot } from '../ui/map/MeDot';
import { StopDisc, TERMINUS_SQUARE, TerminusName, TerminusSquare } from '../ui/map/PlanMarks';
import { useTheme } from '../ui/theme/theme';
import type { MapStop } from './map-view.types';
import type { StopMark, TerminusMark } from './route-data';

/**
 * The marks of the design system standing on the map: the numbered disc of a
 * stop and the dot of the person (`src/ui/map`, design/system/parts/map.js).
 * Both renderers stand the same marks on the map, each centred on its point.
 */

/** How much of itself a stop of an option that is only offered beside the chosen one keeps. */
const FAINT = 0.5;

/** What a screen reader says for a stop: its number on the Route, and its Place. */
export function stopLabel(t: Translator['t'], stop: MapStop): string {
  return t('map.stop', { order: stop.order, name: stop.label });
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
        opacity: mark.faint ? FAINT : 1,
      }}
    >
      <StopDisc order={mark.stop.order} state={mark.stop.state ?? 'next'} />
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

/**
 * A start or a finish on the map of the web: the square of the design system
 * on the point, with its name beside it. Only the square is the mark's box —
 * the map judges whether a mark is in sight by it —, and nothing of it takes
 * a press: a stop near it stays as easy to reach as any other.
 */
export function TerminusOnMap({ end }: { readonly end: TerminusMark['end'] }) {
  const { t } = useTranslator();
  const { space } = useTheme();
  const label = terminusLabel(t, end);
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
        style={{
          position: 'absolute',
          left: TERMINUS_SQUARE + space[6],
          top: -space[12],
          bottom: -space[12],
          width: NAME_ROOM,
          justifyContent: 'center',
        }}
      >
        <TerminusName name={label} />
      </View>
    </View>
  );
}

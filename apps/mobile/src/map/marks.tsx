import { View } from 'react-native';

import { useTranslator, type Translator } from '../i18n/LocaleProvider';
import { Touch } from '../ui/base/Touch';
import { MeDot } from '../ui/map/MeDot';
import { StopDisc } from '../ui/map/PlanMarks';
import { useTheme } from '../ui/theme/theme';
import type { MapStop } from './map-view.types';
import type { StopMark } from './route-data';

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
 * The disc of a stop, with as much room around it as a finger needs: the mark
 * is 24 points across and a target is 44 or 48.
 */
export function StopFace({ mark }: { readonly mark: StopMark }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: theme.size.target,
        height: theme.size.target,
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
 * named picture when it does not.
 */
export function StopOnMap({
  mark,
  onPress,
}: {
  readonly mark: StopMark;
  readonly onPress?: ((routeId: string, stopId: string) => void) | undefined;
}) {
  const { t } = useTranslator();
  const label = stopLabel(t, mark.stop);

  if (onPress === undefined) {
    return (
      <View accessible role="img" aria-label={label} testID="map-stop">
        <StopFace mark={mark} />
      </View>
    );
  }
  return (
    <Touch
      accessibilityLabel={label}
      onPress={() => {
        onPress(mark.routeId, mark.stop.id);
      }}
      testID="map-stop"
    >
      <StopFace mark={mark} />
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

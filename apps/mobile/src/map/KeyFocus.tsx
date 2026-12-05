import { View } from 'react-native';

import { FocusRing } from '../ui/base/Touch';
import { Txt } from '../ui/base/Txt';
import { TERMINUS_SQUARE, TerminusSquare } from '../ui/map/PlanMarks';
import { useTheme } from '../ui/theme/theme';
import type { Covered } from './camera';

/**
 * What a keyboard is shown while the map has its focus: the ring of focus
 * around the part of the map that is not covered, and, while a point is
 * picked, the square of an end at its middle — where Enter puts the point —
 * with the keys that move the map and put it. The words are the screen
 * reader's too, told with the map itself; here they are only seen.
 */
export function KeyFocus({
  covered,
  keys,
}: {
  readonly covered: Covered;
  /** How the point is put; `null` while no point is picked. */
  readonly keys: string | null;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View
      aria-hidden
      pointerEvents="none"
      testID="map-key-focus"
      style={{
        position: 'absolute',
        top: covered.top,
        right: covered.right,
        bottom: covered.bottom,
        left: covered.left,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <FocusRing />
      {keys === null ? null : (
        <>
          <TerminusSquare />
          <View
            style={{
              position: 'absolute',
              top: '50%',
              left: 0,
              right: 0,
              marginTop: TERMINUS_SQUARE / 2 + space[8],
              paddingHorizontal: space[16],
              alignItems: 'center',
            }}
          >
            <View
              style={{
                paddingVertical: space[4],
                paddingHorizontal: space[10],
                borderRadius: theme.radius.full,
                backgroundColor: theme.color.surface,
                boxShadow: theme.lift.marker,
              }}
            >
              <Txt type="caption" centred>
                {keys}
              </Txt>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

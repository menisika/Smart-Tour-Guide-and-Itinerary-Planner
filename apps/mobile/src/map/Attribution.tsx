import { View } from 'react-native';

import { Txt } from '../ui/base/Txt';
import { withAlpha } from '../ui/theme/colour';
import { useTheme } from '../ui/theme/theme';

/** How much of the surface the chip keeps, so that the map shows through (design/system/css/core.css, `.tt-osm`). */
const SURFACE = 0.82;

/**
 * Who the data of the map is by, always in sight (`NFR-19`; ADR-0008,
 * point 6). The words come with the source, as data — the archive states
 * them and the API passes them on — so the map credits whoever its tiles are
 * by and never a name written here.
 *
 * It is drawn by the component and not by the renderer: MapLibre's own
 * control folds itself away on a narrow screen, and on a phone it is a button
 * that opens a dialogue. Neither is "always visible".
 */
export function Attribution({ text }: { readonly text: string }) {
  const theme = useTheme();
  const sun = theme.scheme === 'sun';
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right: theme.space[12],
        bottom: theme.space[8],
        maxWidth: '80%',
        paddingVertical: theme.space[2],
        paddingHorizontal: theme.space[6],
        borderRadius: theme.radius.xs,
        backgroundColor: sun ? theme.color.surface : withAlpha(theme.color.surface, SURFACE),
      }}
      testID="map-attribution"
    >
      <Txt type="micro" tone={sun ? 'ink' : 'ink2'}>
        {text}
      </Txt>
    </View>
  );
}

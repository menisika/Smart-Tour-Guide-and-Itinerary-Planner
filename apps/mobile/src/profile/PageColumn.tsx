import type { ReactNode } from 'react';
import { View } from 'react-native';

import { PANEL_COLUMN, useWide } from '../routes/request/layout';
import { useTheme } from '../ui/theme/theme';

/**
 * What the bar and the body of a page stand lower by on a phone than in a
 * browser: a phone keeps the top of its screen for the bar of the system, a
 * browser has none. The bar of a page stands 58 from the top of a phone and
 * 10 from the top of a page of the web, its body 110 and 62
 * (design/system/css/layout.css; web.css, `.tt-webpage` and `webphone`).
 */
const WITHOUT_SYSTEM_BAR = 48;

/**
 * Where a destination of the application begins, under the bar of the
 * system (design/system/css/screens.css, `.tt-page.is-root`); a page of the
 * web begins one step of the scale from its top (design/system/css/web.css).
 */
export const ROOT_TOP = 66;

/** How much of the top of a page the web gives back: what a phone keeps for the bar of its system. */
export function useTopSpared(): number {
  return useTheme().system === 'web' ? WITHOUT_SYSTEM_BAR : 0;
}

/** Whether the pages stand in a column: a wide window of the web, as the request screen has it. */
export function useColumn(): boolean {
  const wide = useWide();
  return useTheme().system === 'web' && wide;
}

/**
 * Where a page of the Profile or of the set-up stands in its window.
 *
 * On a phone it is the whole screen. On a wide window of the web it is the
 * page of the design system's wide layout (design/system/css/web.css,
 * `.tt-webpage`): a solid column as wide as the panel of the request screen,
 * at the left of the window where that panel and the bar of the sections
 * stand, on the ground of a page. A row is then never wider than a phone's,
 * and a switch stays beside its words.
 *
 * `lifted` is for a page built from `ui/layout/Page`, which places its bar
 * and its body by the measures of a phone: in a browser the page is raised
 * by what a phone keeps for the bar of its system, so the bar and the body
 * stand where the pages of the web have them.
 */
export function PageColumn({
  lifted = false,
  children,
}: {
  readonly lifted?: boolean;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const column = useColumn();
  const spared = useTopSpared();
  const inset = theme.space[16];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <View
        style={
          column
            ? {
                position: 'absolute',
                top: inset,
                bottom: inset,
                left: inset,
                width: PANEL_COLUMN - 2 * inset,
                overflow: 'hidden',
                borderRadius: theme.radius.card,
                backgroundColor: theme.color.surface,
                boxShadow: theme.lift.page,
              }
            : { flex: 1, overflow: 'hidden' }
        }
      >
        <View
          style={{
            position: 'absolute',
            top: lifted ? -spared : 0,
            right: 0,
            bottom: 0,
            left: 0,
          }}
        >
          {children}
        </View>
      </View>
    </View>
  );
}

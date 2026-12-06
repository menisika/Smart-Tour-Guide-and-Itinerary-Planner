import { useRef, type ComponentRef, type ReactNode } from 'react';
import { View } from 'react-native';

import { Pane } from '../base/Pane';
import { useModalFocus } from '../layout/modal-focus';
import { Scrim } from '../layout/Scrim';
import { useTheme } from '../theme/theme';

const PANEL_WIDTH = 440;
const PANEL_TOP_INSET = 22;
const CARD_WIDTH = 440;

/**
 * The panel of a web page (parts/web.js, `panel`): glass, because it is the
 * timetable speaking. What it holds is cut at its foot; its actions stay at
 * the foot. It stands at the left of the window, over the map.
 */
export function WebPanel({
  children,
  foot,
  hug = false,
}: {
  readonly children: ReactNode;
  readonly foot?: ReactNode;
  /**
   * The panel is as tall as what it holds, up to the height of the window,
   * rather than the height of the window: a state of a few lines is not set
   * in a column of empty glass.
   */
  readonly hug?: boolean;
}) {
  const theme = useTheme();
  const { space } = theme;
  const panel = (
    <Pane
      kind="regular"
      corner="card"
      style={
        hug
          ? { flexShrink: 1, minHeight: 0, overflow: 'hidden' }
          : {
              position: 'absolute',
              left: space[16],
              top: space[16],
              bottom: space[16],
              width: PANEL_WIDTH,
              overflow: 'hidden',
            }
      }
    >
      <View
        style={{
          ...(hug ? { flexShrink: 1 } : { flex: 1 }),
          minHeight: 0,
          paddingTop: PANEL_TOP_INSET,
          paddingHorizontal: space[24],
          overflow: 'hidden',
        }}
      >
        {children}
      </View>
      {foot === undefined ? null : (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space[10],
            paddingTop: space[12],
            paddingHorizontal: space[20],
            paddingBottom: space[20],
          }}
        >
          {foot}
        </View>
      )}
    </Pane>
  );
  if (!hug) return panel;
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: space[16],
        top: space[16],
        bottom: space[16],
        width: PANEL_WIDTH,
        alignItems: 'stretch',
      }}
    >
      {panel}
    </View>
  );
}

/** One of the actions at the foot of a panel: they share its width. */
export function PanelAction({ children }: { readonly children: ReactNode }) {
  return (
    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0 }}>{children}</View>
  );
}

/**
 * A card in the middle of the window, over a dimmed page (parts/web.js,
 * `webCard`): what interrupts a page and waits — signing in, deleting the
 * account. Solid. `label` is what a screen reader calls it.
 */
export function WebCard({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  const card = useRef<ComponentRef<typeof View>>(null);
  useModalFocus(card);
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Scrim />
      <View
        ref={card}
        role="dialog"
        aria-modal
        aria-label={label}
        style={{
          width: CARD_WIDTH,
          maxWidth: '100%',
          paddingTop: space[32],
          paddingHorizontal: space[32],
          paddingBottom: space[24],
          borderRadius: theme.radius.sheet,
          backgroundColor: theme.color.surface,
          boxShadow: theme.lift.page,
        }}
      >
        {children}
      </View>
    </View>
  );
}

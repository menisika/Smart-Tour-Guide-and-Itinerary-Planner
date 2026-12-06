import type { ReactNode } from 'react';
import { View } from 'react-native';

import { FILL } from '../../ui/layout/face';
import { Sheet } from '../../ui/sheets/Sheet';
import { useTheme } from '../../ui/theme/theme';
import { WebPanel } from '../../ui/web/Panel';
import { PANEL_COLUMN } from './layout';

export interface FrameProps {
  /** The map component, filling the part of the screen that is the map's. */
  readonly map: ReactNode;
  /** The controls at the top of the map. */
  readonly controls: ReactNode;
  /** The share of the height the map keeps above the sheet on a phone, from 0 to 1. */
  readonly mapShare: number;
  /**
   * The least the map keeps above the sheet on a phone, in points: the
   * controls over it stand clear of the sheet on a short screen and at large
   * text. None when the sheet is drawn up over the map.
   */
  readonly mapLeast?: number;
  /** The room left under the panel of a wide window for the bar of the sections, which floats there. */
  readonly below: number;
  /** A wide window: a panel at the left with the map beside it. */
  readonly wide: boolean;
  /** What the grabber of the sheet says and does. */
  readonly grabberLabel: string;
  readonly onGrabber: () => void;
  /** What the sheet holds, above its foot. */
  readonly children: ReactNode;
  /** The actions at the foot of the sheet. */
  readonly foot?: ReactNode;
  /** A sheet that rises over everything and waits for an answer. */
  readonly over?: ReactNode;
  /** On a wide window, the panel is as tall as what it holds: a state of a few lines. */
  readonly hug?: boolean;
}

/**
 * The arrangement of the request and of the Routes offered: the map with its
 * controls, and a sheet of glass that holds what is being said — on a phone
 * under the map, on a wide window of the web in a panel at its left.
 *
 * The map is given the part of the screen that is in sight and no more: what
 * it is asked to show is then in sight too, and so is the attribution it
 * keeps at its edge. The ground of the map continues behind the sheet.
 */
export function Frame({
  map,
  controls,
  mapShare,
  mapLeast = 0,
  below,
  wide,
  grabberLabel,
  onGrabber,
  children,
  foot,
  over,
  hug = false,
}: FrameProps) {
  const theme = useTheme();
  const { space } = theme;
  const ground = { flex: 1, backgroundColor: theme.color.mGround } as const;

  if (wide) {
    return (
      <View style={ground}>
        <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: PANEL_COLUMN }}>
          {map}
          {controls}
        </View>
        <View style={{ position: 'absolute', top: 0, left: 0, bottom: below, width: PANEL_COLUMN }}>
          {/* The foot stands inside the margins of the panel, on the edges of what is above it. */}
          <WebPanel hug={hug}>
            <View style={hug ? { flexShrink: 1, minHeight: 0 } : { flex: 1, minHeight: 0 }}>
              {children}
            </View>
            {foot === undefined ? null : (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space[8],
                  paddingTop: space[12],
                  paddingBottom: space[20],
                }}
              >
                {foot}
              </View>
            )}
          </WebPanel>
        </View>
        {over === undefined ? null : (
          <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: PANEL_COLUMN }}>
            {over}
          </View>
        )}
      </View>
    );
  }

  const share = `${Math.round(mapShare * 100)}%` as const;
  return (
    <View style={ground}>
      {/* The map and the sheet stand in a column: the sheet begins where the map ends. */}
      <View style={{ height: share, minHeight: mapLeast, flexShrink: 0 }}>{map}</View>
      {controls}
      <View style={{ flex: 1, minHeight: 0, marginBottom: below }}>
        <Sheet top={0} expandLabel={grabberLabel} onExpand={onGrabber}>
          <View style={{ flex: 1, minHeight: 0 }}>{children}</View>
          {foot === undefined ? null : (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[8],
                paddingTop: space[8],
                paddingBottom: space[16],
              }}
            >
              {foot}
            </View>
          )}
        </Sheet>
      </View>
      {over === undefined ? null : <View style={FILL}>{over}</View>}
    </View>
  );
}

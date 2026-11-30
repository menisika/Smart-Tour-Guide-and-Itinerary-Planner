import type { ReactNode } from 'react';

import { Pane } from '../base/Pane';
import { Grabber } from '../layout/Grabber';
import { useTheme } from '../theme/theme';

/** The side margin of what a sheet of the Route holds. */
const SIDE = 18;

/**
 * A sheet of glass over the map, holding what the timetable says
 * (design/system/parts/sheets.js, `sheet`). On iOS it floats off the edges,
 * round on every corner; on Android it is attached to the bottom edge, round
 * at the top. Its grabber is a control with a name.
 */
export function Sheet({
  expandLabel,
  onExpand,
  top,
  children,
}: {
  /** What the grabber says: it opens the sheet. */
  readonly expandLabel: string;
  readonly onExpand?: () => void;
  /** Where the sheet's top stands on the screen. */
  readonly top: number;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const inset = theme.size.sheetInset;
  const android = theme.system === 'android';
  const corner = theme.radius.sheet;
  return (
    <Pane
      kind="regular"
      corner="sheet"
      style={{
        position: 'absolute',
        top,
        left: inset,
        right: inset,
        bottom: inset,
        paddingHorizontal: SIDE,
        overflow: 'hidden',
        ...(android ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : {}),
        borderTopLeftRadius: corner,
        borderTopRightRadius: corner,
      }}
    >
      <Grabber label={expandLabel} {...(onExpand === undefined ? {} : { onPress: onExpand })} />
      {children}
    </Pane>
  );
}

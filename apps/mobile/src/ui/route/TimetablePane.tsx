import type { ReactNode } from 'react';

import { Pane } from '../base/Pane';
import { useTheme } from '../theme/theme';

/**
 * A pane of glass that holds what the timetable says, filling the piece of
 * the screen it stands on (design/system/stage.css, `.tt-pane`).
 */
export function TimetablePane({ children }: { readonly children: ReactNode }) {
  const { space } = useTheme();
  return (
    <Pane
      kind="regular"
      corner="card"
      style={{
        position: 'absolute',
        top: space[8],
        right: space[8],
        bottom: space[8],
        left: space[8],
        paddingVertical: space[16],
        paddingHorizontal: space[16],
        overflow: 'hidden',
      }}
    >
      {children}
    </Pane>
  );
}

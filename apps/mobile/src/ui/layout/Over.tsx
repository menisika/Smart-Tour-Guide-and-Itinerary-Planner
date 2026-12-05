import { useRef, type ComponentRef, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '../theme/theme';
import { FILL } from './face';
import { Grabber } from './Grabber';
import { useModalFocus } from './modal-focus';
import { Scrim } from './Scrim';

/**
 * A sheet that rises over a screen and waits: the screen behind it is dimmed
 * until the sheet is answered or closed. What it holds is read, so it is
 * solid, never glass (design/system/parts/layout.js, `over`).
 */
export function Over({
  label,
  closeLabel,
  onClose,
  children,
}: {
  /** What the sheet is, for a screen reader. */
  readonly label: string;
  /** What the grabber says: it closes the sheet. */
  readonly closeLabel: string;
  readonly onClose?: () => void;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const inset = theme.size.sheetInset;
  const corner = theme.radius.sheet;
  const sheet = useRef<ComponentRef<typeof View>>(null);
  useModalFocus(sheet, onClose);
  return (
    <View style={[FILL, { justifyContent: 'flex-end' }]}>
      <Scrim {...(onClose === undefined ? {} : { onPress: onClose })} />
      <View
        ref={sheet}
        role="dialog"
        aria-modal
        aria-label={label}
        style={{
          marginHorizontal: inset,
          marginBottom: inset,
          maxHeight: '82%',
          paddingHorizontal: space[20],
          paddingBottom: android ? space[32] : space[24],
          borderTopLeftRadius: corner,
          borderTopRightRadius: corner,
          borderBottomLeftRadius: android ? 0 : corner,
          borderBottomRightRadius: android ? 0 : corner,
          overflow: 'hidden',
          backgroundColor: android ? theme.color.mdSurfaceHigh : theme.color.surface,
          boxShadow: android ? theme.lift.md3 : theme.lift.page,
        }}
      >
        <Grabber label={closeLabel} {...(onClose === undefined ? {} : { onPress: onClose })} />
        {children}
      </View>
    </View>
  );
}

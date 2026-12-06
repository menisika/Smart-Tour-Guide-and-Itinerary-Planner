import { useRef, type ComponentRef, type ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { useTheme } from '../theme/theme';
import { FILL } from './face';
import { Grabber } from './Grabber';
import { useModalFocus } from './modal-focus';
import { Scrim } from './Scrim';
import { SheetHead } from './SheetHead';

/**
 * The close key of a sheet's head: the cross a pointer sees (ui-rules 1.3,
 * 1.8), a round key of the system's control size, as the keys of a stepper
 * are.
 */
function CloseKey({ label, onPress }: { readonly label: string; readonly onPress: () => void }) {
  const theme = useTheme();
  const { color } = theme;
  const side = theme.size.control;
  // Set on the line of the title, the key adds nothing to the height of the head.
  const line = theme.text('title').lineHeight ?? side;
  return (
    <Touch
      accessibilityLabel={label}
      onPress={onPress}
      style={{ marginVertical: Math.min(0, (line - side) / 2), borderRadius: theme.radius.full }}
    >
      <View
        style={{
          width: side,
          height: side,
          borderRadius: theme.radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.surface2,
          ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
        }}
      >
        <Icon name="close" tone="ink2" />
      </View>
    </Touch>
  );
}

/**
 * A sheet that rises over a screen and waits: the screen behind it is dimmed
 * until the sheet is answered or closed. What it holds is read, so it is
 * solid, never glass (design/system/parts/layout.js, `over`).
 */
export function Over({
  label,
  title,
  note,
  closeLabel,
  onClose,
  children,
}: {
  /** What the sheet is, for a screen reader. */
  readonly label: string;
  /**
   * The head of the sheet: what it is for, and a line under it. With it, on
   * iOS and the web, the head ends in a cross that closes the sheet — a way
   * out a mouse finds on a desk, beside the grabber, a press on the dimmed
   * page and Escape. Android's sheet closes by the system's own back.
   */
  readonly title?: string;
  readonly note?: string;
  /** What the grabber and the cross say: they close the sheet. */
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
        {title === undefined ? null : !android && onClose !== undefined ? (
          // The head stands over the reach of the grabber, which runs under the
          // title: a press on the cross is the cross's. Android's sheet closes by
          // the system's own back, and has no cross.
          <View style={{ zIndex: 2 }}>
            <SheetHead
              title={title}
              {...(note === undefined ? {} : { note })}
              trailing={<CloseKey label={closeLabel} onPress={onClose} />}
            />
          </View>
        ) : (
          <SheetHead title={title} {...(note === undefined ? {} : { note })} />
        )}
        {children}
      </View>
    </View>
  );
}

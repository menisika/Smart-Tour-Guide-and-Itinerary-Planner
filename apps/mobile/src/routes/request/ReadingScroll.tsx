import { useState, type ReactNode } from 'react';
import { ScrollView, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '../../ui/theme/theme';

/** The ring of keyboard focus, as every control draws it (`ui/base/Touch`), inside the edge of the region. */
const FOCUS_RING = { width: 2.5, offset: -3 } as const;

/**
 * Something to read that may be longer than its sheet, with no control in it.
 * A keyboard reaches a scrolling region through what can be focused inside
 * it; where nothing can, the region itself takes the focus, so that the arrow
 * keys scroll it (WCAG 2.2, criterion 2.1.1) — and shows that it has it.
 */
export function ReadingScroll({
  label,
  contentContainerStyle,
  children,
}: {
  /** What is read here, for a screen reader. */
  readonly label: string;
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <ScrollView
      role="group"
      aria-label={label}
      tabIndex={0}
      onFocus={(event) => {
        // The ring is for a keyboard: a browser says whether the focus came from one.
        const target = event.target as unknown as { matches?: (selector: string) => boolean };
        setFocused(
          event.target === event.currentTarget && (target.matches?.(':focus-visible') ?? true),
        );
      }}
      onBlur={() => {
        setFocused(false);
      }}
      style={[
        { flex: 1, borderRadius: theme.radius.s },
        focused
          ? {
              outlineStyle: 'solid',
              outlineWidth: FOCUS_RING.width,
              outlineOffset: FOCUS_RING.offset,
              outlineColor: theme.color.focus,
            }
          : null,
      ]}
      contentContainerStyle={contentContainerStyle}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

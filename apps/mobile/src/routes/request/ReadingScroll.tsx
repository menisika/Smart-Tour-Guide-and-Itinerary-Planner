import { useState, type ReactNode } from 'react';
import { ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';

import { FocusRing, focusIsToShow, NO_OUTLINE } from '../../ui/base/Touch';

/**
 * Something to read that may be longer than its sheet, with no control in it.
 * A keyboard reaches a scrolling region through what can be focused inside
 * it; where nothing can, the region itself takes the focus, so that the arrow
 * keys scroll it (WCAG 2.2, criterion 2.1.1) — and shows that it has it, with
 * the ring every control draws for keyboard focus, inside its own edge.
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
  const [focused, setFocused] = useState(false);

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView
        role="group"
        aria-label={label}
        tabIndex={0}
        onFocus={(event) => {
          setFocused(focusIsToShow(event));
        }}
        onBlur={() => {
          setFocused(false);
        }}
        style={[{ flex: 1 }, NO_OUTLINE]}
        contentContainerStyle={contentContainerStyle}
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
      {focused ? <FocusRing /> : null}
    </View>
  );
}

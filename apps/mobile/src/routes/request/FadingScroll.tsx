import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '../../ui/theme/theme';

/** What the browser knows and React Native's types do not: a mask. */
type Masked = ViewStyle & { maskImage?: string; WebkitMaskImage?: string };

/**
 * A scrolling part of a sheet that says when there is more of it below: its
 * foot fades out while what is under the edge is not in sight, so that a
 * field below the fold is not taken for the end of the form. On the web the
 * fade is a mask, which leaves the glass behind as it is; a phone shows its
 * own scroll bar instead, which Android keeps in sight.
 */
export function FadingScroll({
  contentContainerStyle,
  children,
}: {
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) {
  const { color, space } = useTheme();
  const [frame, setFrame] = useState(0);
  const [content, setContent] = useState(0);
  const [offset, setOffset] = useState(0);
  // A point of slack: a scroll that stops a fraction short of its end is at its end.
  const moreBelow = content - frame - offset > 1;
  // A mask keeps what its colour covers; only how opaque the colour is counts.
  const fade = `linear-gradient(180deg, ${color.ink} calc(100% - ${space[32]}px), transparent)`;
  const masked: Masked =
    Platform.OS === 'web' && moreBelow ? { maskImage: fade, WebkitMaskImage: fade } : {};

  return (
    <ScrollView
      style={[{ flex: 1 }, masked]}
      contentContainerStyle={contentContainerStyle}
      showsVerticalScrollIndicator={Platform.OS !== 'web'}
      persistentScrollbar
      scrollEventThrottle={32}
      onLayout={(event) => {
        setFrame(event.nativeEvent.layout.height);
      }}
      onContentSizeChange={(_, height) => {
        setContent(height);
      }}
      onScroll={(event) => {
        setOffset(event.nativeEvent.contentOffset.y);
      }}
    >
      {children}
    </ScrollView>
  );
}

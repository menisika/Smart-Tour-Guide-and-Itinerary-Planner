import type { ReactNode } from 'react';
import { ScrollView, View, type DimensionValue } from 'react-native';

import { useTheme } from '../theme/theme';
import { FILL } from './face';

/** Where the body of a page begins under the bar. */
const BODY_TOP = { ios: 110, android: 104 } as const;

/**
 * A page: solid, because it is read (design/system/parts/layout.js, `page`).
 * The head, when there is one, stands at the top and the body begins under
 * it; otherwise the body begins under the bar. A screen arranges these parts
 * and draws nothing of its own.
 *
 * The words come first. The body takes the height its words and its actions
 * need, and the head gives way to it: the head takes a share of the page with
 * a ceiling, and shrinks below that share, as far as its least, where the
 * page is short — a window on its side, or text enlarged in a browser. Below
 * that least the page scrolls as a whole, head and all; nothing scrolls in a
 * box of its own inside it. Where there is room to spare, the body takes it,
 * so that what stands at its foot reaches the bottom of the page.
 *
 * The head is laid out, not measured: it is right in the first paint of a
 * page drawn on the server, where the window has no size yet.
 */
export function Page({
  bar,
  hero,
  heroHeight = 0,
  heroMaxHeight,
  heroMinHeight,
  children,
}: {
  readonly bar?: ReactNode;
  readonly hero?: ReactNode;
  /** The height of the head, when there is one: in points, or a share of the page (`'52%'`). */
  readonly heroHeight?: DimensionValue;
  /** The most the head takes, in points. */
  readonly heroMaxHeight?: number;
  /** The least the head gives way to before the page scrolls, in points; without it the head keeps its height. */
  readonly heroMinHeight?: number;
  readonly children?: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const headed = hero !== undefined;
  return (
    <View style={[FILL, { backgroundColor: theme.color.surface }]}>
      <ScrollView
        // Without a head the page scrolls under the bar, never behind its title.
        style={{ flex: 1, marginTop: headed ? 0 : android ? BODY_TOP.android : BODY_TOP.ios }}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        {headed ? (
          <View
            style={{
              height: heroHeight,
              ...(heroMaxHeight === undefined ? {} : { maxHeight: heroMaxHeight }),
              ...(heroMinHeight === undefined
                ? { flexShrink: 0 }
                : { minHeight: heroMinHeight, flexShrink: 1 }),
            }}
          >
            {hero}
          </View>
        ) : null}
        <View
          style={{
            flexGrow: 1,
            flexShrink: 0,
            paddingTop: headed ? space[16] : space[4],
            paddingHorizontal: android ? space[16] : space[20],
          }}
        >
          {children}
        </View>
      </ScrollView>
      {bar}
    </View>
  );
}

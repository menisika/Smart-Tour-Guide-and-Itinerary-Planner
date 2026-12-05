import type { ReactNode } from 'react';
import { View, type DimensionValue } from 'react-native';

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
 * The head is laid out, not measured: its height may be a share of the page
 * with a ceiling, so it is right in the first paint of a page drawn on the
 * server, where the window has no size yet, and gives way to the words when
 * the page is short — a window on its side, or text enlarged in a browser.
 */
export function Page({
  bar,
  hero,
  heroHeight = 0,
  heroMaxHeight,
  children,
}: {
  readonly bar?: ReactNode;
  readonly hero?: ReactNode;
  /** The height of the head, when there is one: in points, or a share of the page (`'52%'`). */
  readonly heroHeight?: DimensionValue;
  /** The most the head takes, in points. */
  readonly heroMaxHeight?: number;
  readonly children?: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const headed = hero !== undefined;
  return (
    <View style={[FILL, { backgroundColor: theme.color.surface }]}>
      {headed ? (
        <View
          style={{
            height: heroHeight,
            ...(heroMaxHeight === undefined ? {} : { maxHeight: heroMaxHeight }),
            flexShrink: 0,
          }}
        >
          {hero}
        </View>
      ) : null}
      <View
        style={{
          flex: 1,
          minHeight: 0,
          marginTop: headed ? 0 : android ? BODY_TOP.android : BODY_TOP.ios,
          paddingTop: headed ? space[16] : space[4],
          paddingHorizontal: android ? space[16] : space[20],
          overflow: 'hidden',
        }}
      >
        {children}
      </View>
      {bar}
    </View>
  );
}

import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '../theme/theme';
import { FILL } from './face';

/** Where the body of a page begins under the bar. */
const BODY_TOP = { ios: 110, android: 104 } as const;

/**
 * A page: solid, because it is read (design/system/parts/layout.js, `page`).
 * The head, when there is one, stands at the top and the body begins under
 * it; otherwise the body begins under the bar. A screen arranges these parts
 * and draws nothing of its own.
 */
export function Page({
  bar,
  hero,
  heroHeight = 0,
  children,
}: {
  readonly bar?: ReactNode;
  readonly hero?: ReactNode;
  /** The height of the head, when there is one. */
  readonly heroHeight?: number;
  readonly children?: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const headed = hero !== undefined;
  return (
    <View style={[FILL, { backgroundColor: theme.color.surface }]}>
      {hero}
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          top: headed ? heroHeight : android ? BODY_TOP.android : BODY_TOP.ios,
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

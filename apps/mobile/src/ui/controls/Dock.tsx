import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '../theme/theme';

/**
 * The foot of a screen: the prominent action and what stands beside it, in a
 * row — or one under another, when two long labels do not fit side by side.
 */
export function Dock({
  children,
  stacked = false,
}: {
  readonly children: ReactNode;
  readonly stacked?: boolean;
}) {
  const { space } = useTheme();
  return (
    <View
      style={{
        flexDirection: stacked ? 'column' : 'row',
        alignItems: stacked ? 'stretch' : 'center',
        gap: space[8],
        paddingHorizontal: space[16],
        paddingVertical: space[12],
      }}
    >
      {children}
    </View>
  );
}

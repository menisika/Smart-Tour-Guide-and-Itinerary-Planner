import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useTheme } from '../theme/theme';

/** Chips in rows that wrap; the full targets of the chips touch from row to row. */
export function Chips({ children }: { readonly children: ReactNode }) {
  const { space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[8] }}>{children}</View>
  );
}

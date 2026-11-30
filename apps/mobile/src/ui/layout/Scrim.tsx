import { View } from 'react-native';

import { useTheme } from '../theme/theme';
import { FILL } from './face';

/** What dims a screen behind something that waits for an answer. */
export function Scrim() {
  const theme = useTheme();
  return <View aria-hidden style={[FILL, { backgroundColor: theme.color.scrim }]} />;
}

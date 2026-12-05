import { Pressable, View } from 'react-native';

import { useTheme } from '../theme/theme';
import { FILL } from './face';

/**
 * What dims a screen behind something that waits for an answer. With
 * `onPress`, a press on it closes what waits — a pointer's way out; it is no
 * control of its own, and the keyboard closes the same thing by Escape.
 */
export function Scrim({ onPress }: { readonly onPress?: () => void } = {}) {
  const theme = useTheme();
  const style = [FILL, { backgroundColor: theme.color.scrim }];
  return onPress === undefined ? (
    <View aria-hidden style={style} />
  ) : (
    <Pressable aria-hidden tabIndex={-1} accessible={false} onPress={onPress} style={style} />
  );
}

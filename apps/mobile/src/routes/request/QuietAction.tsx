import { View } from 'react-native';

import { Action } from '../../ui/controls/Action';
import { useTheme } from '../../ui/theme/theme';

/**
 * A quiet action at the start of its own line, its words on the left edge of
 * what stands above it. A quiet action is words with room around them to be
 * touched; that room is moved out past the edge, so that the words — which
 * are all that is seen of it — stand in line with the title and the text.
 */
export function QuietAction({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) {
  const { space } = useTheme();
  return (
    // The room of a quiet action at its start is `space[12]` (`ui/controls/Action`).
    <View style={{ alignItems: 'flex-start', marginLeft: -space[12] }}>
      <Action kind="plain" label={label} onPress={onPress} />
    </View>
  );
}

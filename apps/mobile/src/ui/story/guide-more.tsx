import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { Chip } from '../controls/Chip';
import { Chips } from '../controls/Chips';
import { useTheme } from '../theme/theme';

/**
 * A "More" block of a Story (KNW-10; design/system/parts/story.js, `more`): a
 * theme the listener likes is added to the Story by itself, set as the Story
 * is; the other themes are one tap away.
 */
export function More({
  title,
  text,
  others,
  themes,
  onTheme,
}: {
  /** The theme the block is about. */
  readonly title: string;
  readonly text: string;
  /** The name of the other themes. */
  readonly others: string;
  readonly themes: readonly { readonly label: string; readonly on: boolean }[];
  readonly onTheme?: (label: string) => void;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View
      style={{
        marginTop: space[16],
        paddingTop: space[12],
        borderTopWidth: 0.5,
        borderTopColor: theme.color.rule,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[6],
          marginBottom: space[6],
        }}
      >
        <Icon name="plus" size={theme.size.iconS} tone="accentInk" />
        <Txt type="labelStrong" tone="accentInk" role="heading" aria-level={2}>
          {title}
        </Txt>
      </View>
      <Txt type="guideBody">{text}</Txt>
      <Txt type="label" tone="ink2" style={{ marginTop: space[12] }}>
        {others}
      </Txt>
      <Chips>
        {themes.map((item) => (
          <Chip
            key={item.label}
            label={item.label}
            on={item.on}
            {...(onTheme === undefined
              ? {}
              : {
                  onPress: () => {
                    onTheme(item.label);
                  },
                })}
          />
        ))}
      </Chips>
    </View>
  );
}

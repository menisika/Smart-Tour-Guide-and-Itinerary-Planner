import type { ViewStyle } from 'react-native';

import { Txt } from '../base/Txt';
import type { Theme } from '../theme/theme';
import { useTheme } from '../theme/theme';

/** The hairline between two rows of a list; the first row has none. */
export function ruleAbove(theme: Theme, first: boolean): ViewStyle {
  return first ? {} : { borderTopWidth: 0.5, borderTopColor: theme.color.rule };
}

/** The title over a group of rows: grey on iOS, in the accent on Android, flush with the rows. */
export function ListTitle({ children }: { readonly children: string }) {
  const theme = useTheme();
  const android = theme.system === 'android';
  return (
    <Txt
      type="label"
      tone={android ? 'accentInk' : 'ink2'}
      role="heading"
      aria-level={2}
      style={{ marginBottom: theme.space[6], marginLeft: android ? 0 : theme.space[16] }}
    >
      {children}
    </Txt>
  );
}

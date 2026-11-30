import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { Txt } from '../base/Txt';
import { Raised } from '../layout/Raised';
import { useTheme } from '../theme/theme';

/**
 * A question that does not wait: it stands over the content and can be left
 * unanswered — nothing is dimmed and nothing is blocked (FBK-2;
 * design/system/parts/sheets.js, `ask`).
 */
export function Ask({
  text,
  children,
  style,
}: {
  readonly text: string;
  /** The keys that answer it. */
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <Raised
      role="group"
      aria-label={text}
      corner="sheet"
      cornerAndroid="m"
      style={[
        {
          paddingTop: space[12],
          paddingHorizontal: space[16],
          paddingBottom: space[16],
        },
        style,
      ]}
    >
      <Txt type="bodyStrong" style={{ marginBottom: space[10] }}>
        {text}
      </Txt>
      {children}
    </Raised>
  );
}
